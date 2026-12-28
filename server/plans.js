import { createHash, timingSafeEqual } from 'node:crypto'
import { domainToASCII } from 'node:url'
import { check, clean, optionsFor, supports } from './access.js'
import { activeSettings, categories, features, includes } from '../shared/features.js'

export const planSchema = `
CREATE TABLE IF NOT EXISTS ticketly_plans (
  guild text PRIMARY KEY REFERENCES servers(id),
  tier text NOT NULL CHECK (tier IN ('Plus','Premium')),
  expires timestamptz,
  settings jsonb NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ticketly_redemptions (
  guild text REFERENCES servers(id),
  digest text NOT NULL,
  actor text NOT NULL,
  tier text NOT NULL,
  redeemed timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild, digest)
);
CREATE TABLE IF NOT EXISTS ticketly_code_limits (
  scope text PRIMARY KEY,
  started timestamptz NOT NULL,
  attempts integer NOT NULL
);
CREATE TABLE IF NOT EXISTS ticketly_xp (
  guild text REFERENCES servers(id),
  account text NOT NULL,
  name text NOT NULL,
  points bigint NOT NULL,
  last_award timestamptz NOT NULL,
  PRIMARY KEY (guild, account)
);
CREATE INDEX IF NOT EXISTS ticketly_top ON ticketly_xp(guild, points DESC);
CREATE TABLE IF NOT EXISTS ticketly_notes (
  id bigserial PRIMARY KEY,
  ticket integer NOT NULL REFERENCES tickets(id),
  author text NOT NULL,
  name text NOT NULL,
  body text NOT NULL,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticketly_note_history ON ticketly_notes(ticket, id DESC);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS urgent boolean NOT NULL DEFAULT false;
`

const lifetimeHash = 'e701b02813bf2524add4c2a1482e0594ca74f0a2cb0032b5a95dcab206c0f503'
const digest = (value) => createHash('sha256').update(value).digest('hex')
const matches = (a, b) =>
  /^[a-f0-9]{64}$/.test(b) && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
const paid = (tier) => ['Plus', 'Premium'].includes(tier)

export function promotions(env) {
  const permanent = env.TICKETLY_LIFETIME_SHA256 || lifetimeHash
  let trials
  try {
    trials = JSON.parse(env.TICKETLY_TRIAL_CODES || '[]')
  } catch {
    throw Error('TICKETLY_TRIAL_CODES must contain a JSON array.')
  }
  if (permanent !== 'disabled' && !/^[a-f0-9]{64}$/.test(permanent))
    throw Error('Invalid TICKETLY_LIFETIME_SHA256 configuration.')
  if (
    !Array.isArray(trials) ||
    trials.length > 100 ||
    !trials.every(
      (t) =>
        t &&
        paid(t.plan) &&
        typeof t.code === 'string' &&
        t.code.trim().length >= 8 &&
        t.code.length <= 180,
    )
  )
    throw Error('Invalid TICKETLY_TRIAL_CODES configuration.')
  const offers = trials.map((t) => ({ plan: t.plan, hash: digest(t.code.trim()) }))
  return (code, plan) => {
    if (!paid(plan)) return null
    const hash = digest(code)
    if (matches(hash, permanent)) return { hash, lifetime: true }
    if (offers.some((t) => t.plan === plan && matches(hash, t.hash))) return { hash, lifetime: false }
    return null
  }
}

export async function readPlan(client, gid) {
  const {
    rows: [row],
  } = await client.query(
    `SELECT tier, expires, settings, revision FROM ticketly_plans
     WHERE guild=$1 AND (expires IS NULL OR expires > now())`,
    [gid],
  )
  return {
    tier: row?.tier || 'Free',
    expires: row?.expires || null,
    lifetime: !!row && !row.expires,
    revision: row?.revision || 0,
    settings: row?.settings || {},
  }
}

export function validateModules(input, tier, channels = [], intents = {}) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Choose your features.', 400)
  const result = {}
  for (const [key, config] of Object.entries(input)) {
    check(includes(tier, key), 'This feature is not included in the current plan.', 403)
    const spec = features[key]
    check(typeof config?.enabled === 'boolean', 'Invalid feature switch.', 400)
    if (!config.enabled) continue
    check(!spec.intent || intents[spec.intent], 'Enable the required Discord intent first.', 409)
    const entry = { enabled: true }
    for (const [field, rule] of Object.entries(spec.fields)) {
      let value = config[field] ?? rule.value
      const invalid = 'Check ' + rule.label.toLowerCase() + ' in ' + spec.label + '.'
      const valid = (condition) => check(condition, invalid, 400)
      switch (rule.type) {
        case 'number':
          valid(Number.isInteger(value) && value >= rule.min && value <= rule.max)
          break
        case 'select':
          valid(rule.options.includes(value))
          break
        case 'channel':
          valid(channels.some((c) => c.id === value))
          break
        case 'text':
          value = clean(value, rule.max)
          break
        default:
          valid(Array.isArray(value) && value.length <= rule.max)
          value = [...new Set(value.map((item) => clean(item, key === 'templates' ? 500 : 100)))]
          if (field === 'items') valid(value.length)
          if (key === 'categories') valid(value.every((v) => v.length <= 30 && !categories.includes(v)))
          if (key === 'files') valid(value.every((v) => /^[a-z0-9]{1,15}$/i.test(v)))
          if (rule.type === 'ids') valid(value.every((v) => /^\d{1,22}$/.test(v)))
          if (rule.type === 'domains')
            value = value.map((v) => {
              valid(!/[:/@\\?#\s]/u.test(v))
              const host = domainToASCII(v.toLowerCase())
              valid(/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(host))
              return host
            })
      }
      entry[field] = value
    }
    result[key] = entry
  }
  for (const key of Object.keys(result)) {
    check(!features[key].requires || result[features[key].requires], 'Turn on message XP first.', 400)
  }
  return result
}

export function planStore(pool, transaction, event, env) {
  const lookup = promotions(env)
  const intents = intentFlags(env)
  const cache = new Map()
  const invalidate = (gid) => cache.delete(gid)
  async function runtime(gid) {
    const hit = cache.get(gid)
    if (hit && hit.until > Date.now()) return hit.value
    // Coalesce concurrent Discord events. Never keep an expired entitlement.
    const item = { until: Date.now() + 10000 }
    item.value = pool
      .query(
        `SELECT p.tier, p.settings, p.expires
      FROM ticketly_plans p JOIN servers s ON s.id=p.guild
      WHERE p.guild=$1 AND s.active AND (p.expires IS NULL OR p.expires>now())`,
        [gid],
      )
      .then(({ rows: [row] }) => {
        if (row?.expires) item.until = Math.min(item.until, row.expires.getTime())
        if (!row) return { tier: 'Free', settings: {} }
        // A host can revoke either privileged intent without editing every server.
        for (const key of Object.keys(row.settings)) {
          const intent = features[key]?.intent
          if (intent && !intents[intent]) delete row.settings[key]
        }
        return row
      })
      .catch((err) => {
        invalidate(gid)
        throw err
      })
    if (cache.size >= 10000) cache.delete(cache.keys().next().value)
    cache.set(gid, item)
    return item.value
  }
  const update =
    (fn) =>
    async (gid, ...args) => {
      const result = await fn(gid, ...args)
      invalidate(gid)
      return result
    }
  const read = (gid) => readPlan(pool, gid)

  async function limit(scope) {
    const {
      rows: [row],
    } = await pool.query(
      `
      INSERT INTO ticketly_code_limits AS l (scope, started, attempts)
      VALUES ($1, now(), 1) ON CONFLICT(scope) DO UPDATE SET
        attempts=CASE WHEN l.started <= now()-interval '10 minutes' THEN 1 ELSE l.attempts+1 END,
        started=CASE WHEN l.started <= now()-interval '10 minutes' THEN now() ELSE l.started END
      RETURNING attempts`,
      [scope],
    )
    check(row.attempts <= 10, 'Too many attempts. Try again in ten minutes.', 429)
  }

  async function redeem(gid, actor, body) {
    check(actor.manage, 'Manage Server is required.')
    check(paid(body?.plan), 'Select Plus or Premium.', 400)
    const plan = body.plan
    const code = clean(body.code, 180)
    await limit('account:' + actor.id)
    await limit('guild:' + gid)
    const offer = lookup(code, plan)
    check(offer, 'That code is not valid for this plan.', 400)

    return transaction(async (one, conn) => {
      check(
        await one('SELECT id FROM servers WHERE id=$1 AND active FOR UPDATE', gid),
        'Server not linked.',
      )
      const previous = await readPlan(conn, gid)
      if (previous.lifetime) {
        check(offer.lifetime, 'This server already has permanent access.', 409)
        if (previous.tier === plan || previous.tier === 'Premium') return previous
      }
      check(!(previous.tier === 'Premium' && plan === 'Plus'), 'This server already has Premium.', 409)
      if (!offer.lifetime) {
        const receipt = await one(
          `INSERT INTO ticketly_redemptions(guild,digest,actor,tier)
          VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING guild`,
          gid,
          offer.hash,
          actor.id,
          plan,
        )
        check(receipt, 'This server has already used this trial.', 409)
      }
      // A different monthly code extends the same active tier. An upgrade starts a new month.
      await one(
        `INSERT INTO ticketly_plans AS p(guild,tier,expires)
        VALUES($1,$2,CASE WHEN $3 THEN NULL ELSE now()+interval '1 month' END)
        ON CONFLICT(guild) DO UPDATE SET tier=EXCLUDED.tier, revision=p.revision+1,
        expires=CASE WHEN $3 THEN NULL
          WHEN p.tier=$2 AND p.expires>now() THEN p.expires+interval '1 month'
          ELSE now()+interval '1 month' END,
        settings=CASE WHEN p.expires<=now() THEN '{}'::jsonb ELSE p.settings END`,
        gid,
        plan,
        offer.lifetime,
      )
      await event(
        gid,
        actor,
        'Activated ' + plan + (offer.lifetime ? ' permanently' : ' for one month'),
        'Website',
        null,
        conn,
      )
      return readPlan(conn, gid)
    })
  }

  async function save(gid, actor, body, channels, intents) {
    check(actor.manage, 'Manage Server is required.')
    return transaction(async (one, conn) => {
      check(
        await one('SELECT id FROM servers WHERE id=$1 AND active FOR UPDATE', gid),
        'Server not linked.',
      )
      const plan = await readPlan(conn, gid)
      check(paid(plan.tier), 'An active subscription is required.')
      check(body?.revision === plan.revision, 'The settings changed. Reload before saving.', 409)
      const settings = validateModules(body.settings, plan.tier, channels, intents)
      await one(
        'UPDATE ticketly_plans SET settings=$2,revision=revision+1 WHERE guild=$1',
        gid,
        settings,
      )
      await event(gid, actor, 'Updated subscription features', 'Website', null, conn)
      return readPlan(conn, gid)
    })
  }

  async function award(gid, user, config) {
    const {
      rows: [row],
    } = await pool.query(
      `
      INSERT INTO ticketly_xp AS x(guild,account,name,points,last_award)
      VALUES($1,$2,$3,$4,now())
      ON CONFLICT(guild,account) DO UPDATE SET points=x.points+$4, name=$3, last_award=now()
      WHERE x.last_award<=now()-($5::int * interval '1 second')
      RETURNING points`,
      [gid, user.id, user.username, config.points, config.seconds],
    )
    return row ? Number(row.points) : null
  }

  async function scores(gid, member) {
    const { rows } = await pool.query(
      `SELECT account,name,points FROM ticketly_xp
      WHERE guild=$1 AND ($2::text IS NULL OR account=$2)
      ORDER BY points DESC, account LIMIT 10`,
      [gid, member || null],
    )
    return rows
  }

  return { read, runtime, invalidate, redeem: update(redeem), save: update(save), award, scores }
}

export const intentFlags = (env) => ({
  content: env.TICKETLY_MESSAGE_CONTENT === 'true',
  members: env.TICKETLY_MEMBERS === 'true',
})

export function installPlans(app, db, env) {
  const root = '/api/g/:gid'
  const manage = (req) => check(req.actor.manage, 'Manage Server is required.')
  const dashboard = async (req) => ({
    ...(await db.plans.read(req.gid)),
    channels: optionsFor(req.guild, req.member).targets,
    intents: intentFlags(env),
  })
  app.get(root + '/subscription', async (req, res) => {
    manage(req)
    res.json(await dashboard(req))
  })
  app.post(root + '/subscription/redeem', async (req, res) => {
    manage(req)
    await db.plans.redeem(req.gid, req.actor, req.body)
    res.json(await dashboard(req))
  })
  app.post(root + '/subscription/features', async (req, res) => {
    manage(req)
    await db.plans.save(
      req.gid,
      req.actor,
      req.body,
      optionsFor(req.guild, req.member).targets,
      intentFlags(env),
    )
    res.json(await dashboard(req))
  })

  async function staff(req, tool) {
    const ticket = await db.ticket(req.gid, req.actor, req.params.id)
    check(supports(req.actor, ticket), 'Support staff only.')
    const plan = await db.plans.read(req.gid)
    check(activeSettings(plan.tier, plan.settings)[tool], 'This feature is disabled.')
    return ticket
  }
  app.get(root + '/tools/:id/notes', async (req, res) => {
    const ticket = await staff(req, 'notes')
    res.json(
      await db.all(
        'SELECT id,name,body,created FROM ticketly_notes WHERE ticket=$1 ORDER BY id DESC LIMIT 100',
        ticket.id,
      ),
    )
  })
  app.get(root + '/tools/:id/transcript', async (req, res) => {
    const ticket = await staff(req, 'transcript')
    const messages = await db.messages(req.gid, req.actor, ticket.id)
    const lines = messages.map((m) => `[${new Date(m.created).toISOString()}] ${m.name}: ${m.text}`)
    res
      .attachment('ticket-' + ticket.id + '.txt')
      .type('text/plain')
      .send([ticket.subject, ...lines].join('\n\n'))
  })
  app.post(root + '/tools/:id/:tool', async (req, res) => {
    const { tool } = req.params
    check(['priority', 'notes', 'reopen'].includes(tool), 'Unknown ticket tool.', 400)
    const ticket = await staff(req, tool)
    await db.applyTool(req.gid, req.actor, ticket.id, tool, req.body)
    res.json({ ok: true })
  })
}
