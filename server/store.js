import { planSchema, planStore, readPlan } from './plans.js'
import { activeSettings, categories } from '../shared/features.js'
import { check, clean, hasRole, supports } from './access.js'

// ==================================================
// DATABASE SCHEMA
// ==================================================

export const schema = `
CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY,
  name text NOT NULL,
  joined timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS servers (
  id text PRIMARY KEY,
  active boolean NOT NULL DEFAULT true,
  channel text
);

CREATE TABLE IF NOT EXISTS tickets (
  id serial PRIMARY KEY,
  guild text NOT NULL REFERENCES servers(id),
  owner text NOT NULL,
  name text NOT NULL,
  avatar text,
  category text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'Open',
  agent text,
  agent_id text,
  created timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id bigserial PRIMARY KEY,
  ticket integer NOT NULL REFERENCES tickets(id),
  author text NOT NULL,
  name text NOT NULL,
  avatar text,
  text text NOT NULL,
  source text NOT NULL,
  created timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  guild text,
  actor text,
  name text,
  avatar text,
  action text NOT NULL,
  ticket integer,
  source text NOT NULL,
  created timestamptz DEFAULT now()
);

ALTER TABLE servers
  ADD COLUMN IF NOT EXISTS intake boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS open_limit integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS support_role text,
  ADD COLUMN IF NOT EXISTS usage_role text,
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT 'Contact support',
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT 'Open a private ticket and our support team will get back to you.',
  ADD COLUMN IF NOT EXISTS button text NOT NULL DEFAULT 'Create ticket',
  ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '#875BFA';

CREATE TABLE IF NOT EXISTS panels (
  id uuid PRIMARY KEY,
  guild text NOT NULL REFERENCES servers(id),
  channel text NOT NULL,
  support_role text NOT NULL,
  usage_role text NOT NULL,
  message text,
  title text NOT NULL,
  description text NOT NULL,
  button text NOT NULL,
  color text NOT NULL,
  creator text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  active boolean DEFAULT false
);

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS panel_id uuid REFERENCES panels(id),
  ADD COLUMN IF NOT EXISTS support_role text,
  ADD COLUMN IF NOT EXISTS interaction_id text;

CREATE UNIQUE INDEX IF NOT EXISTS ticket_interactions
  ON tickets(interaction_id)
  WHERE interaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS panels_by_server
  ON panels(guild, created DESC);

CREATE INDEX IF NOT EXISTS guild_tickets
  ON tickets(guild, id DESC);

CREATE INDEX IF NOT EXISTS guild_events
  ON events(guild, id DESC);

CREATE INDEX IF NOT EXISTS thread
  ON messages(ticket, id);

CREATE INDEX IF NOT EXISTS support_tickets
  ON tickets(guild, support_role, status);

${planSchema}
`

// ==================================================
// VALIDATION
// ==================================================

function number(id) {
  const n = Number(id)

  check(
    Number.isInteger(n) && n > 0 && n < 2147483648,

    'Invalid ticket number.',
    400,
  )

  return n
}

function publicTicket(ticket, user) {
  const { interaction_id, ...safe } = ticket

  return {
    ...safe,

    staff: supports(user, ticket),

    canClaim: supports(user, ticket) && ticket.status !== 'Closed' && !ticket.agent_id,

    canClose: supports(user, ticket) && ticket.status !== 'Closed',
  }
}

// ==================================================
// DATABASE STORE
// ==================================================

export function store(pool, notify = async () => {}, env = process.env) {
  const all = async (sql, ...params) => (await pool.query(sql, params)).rows

  // ================================================
  // ACTIVITY LOGGING
  // ================================================

  const event = (gid, user, action, source = 'Website', id = null, db = pool) =>
    db.query(
      `INSERT INTO events(
        guild,
        actor,
        name,
        avatar,
        action,
        ticket,
        source
      )
      VALUES($1,$2,$3,$4,$5,$6,$7)`,

      [gid, user.id, user.name, user.avatar, action, id, source],
    )

  // ================================================
  // CONNECTED SERVERS
  // ================================================

  const enabled = async (gid) => (await all('SELECT * FROM servers WHERE id=$1 AND active', gid))[0]

  // ================================================
  // DATABASE TRANSACTIONS
  // ================================================

  async function transaction(fn) {
    const conn = await pool.connect()

    const one = async (sql, ...params) => (await conn.query(sql, params)).rows[0]

    try {
      await conn.query('BEGIN')

      const result = await fn(one, conn)

      await conn.query('COMMIT')

      return result
    } catch (e) {
      await conn.query('ROLLBACK')
      throw e
    } finally {
      conn.release()
    }
  }

  // ================================================
  // ACCESSIBLE TICKETS
  // ================================================

  async function list(gid, user) {
    const tickets = await all(
      `SELECT * FROM tickets
       WHERE guild=$1
       AND (
         owner=$2
         OR support_role=ANY($3::text[])
       )
       ORDER BY id DESC`,

      gid,
      user.id,
      user.roles || [],
    )

    return tickets.map((ticket) => publicTicket(ticket, user))
  }

  // ================================================
  // INDIVIDUAL TICKET
  // ================================================

  async function ticket(gid, user, id) {
    const rows = await all(
      `SELECT * FROM tickets
       WHERE guild=$1
       AND id=$2
       AND (
         owner=$3
         OR support_role=ANY($4::text[])
       )`,

      gid,
      number(id),
      user.id,
      user.roles || [],
    )

    check(rows.length, 'Ticket unavailable.', 404)

    return publicTicket(rows[0], user)
  }

  // ================================================
  // TICKET MESSAGES
  // ================================================

  async function messages(gid, user, id) {
    const current = await ticket(gid, user, id)

    return all(
      `SELECT * FROM messages
       WHERE ticket=$1
       ORDER BY id ASC`,

      current.id,
    )
  }

  // ================================================
  // SUPPORT WORKSPACE
  // ================================================

  async function isSupport(gid, user) {
    const server = await enabled(gid)

    if (!server) return false

    if (hasRole(user, server.support_role)) {
      return true
    }

    const rows = await all(
      `SELECT 1 FROM panels
       WHERE guild=$1
       AND active
       AND support_role=ANY($2::text[])

       UNION ALL

       SELECT 1 FROM tickets
       WHERE guild=$1
       AND status!='Closed'
       AND support_role=ANY($2::text[])

       LIMIT 1`,

      gid,
      user.roles || [],
    )

    return rows.length > 0
  }

  async function supportTickets(gid, user) {
    check(await isSupport(gid, user), 'You do not have a support role in this server.', 403)

    const rows = await all(
      `SELECT * FROM tickets
       WHERE guild=$1
       AND status!='Closed'
       AND support_role=ANY($2::text[])
       ORDER BY id DESC`,

      gid,
      user.roles || [],
    )

    return rows.map((t) => publicTicket(t, user))
  }

  // ================================================
  // TICKET PANELS
  // ================================================

  async function panel(gid, id) {
    return (
      await all(
        `SELECT * FROM panels
         WHERE guild=$1
         AND id=$2
         AND active`,

        gid,
        id,
      )
    )[0]
  }

  const panels = (gid) =>
    all(
      `SELECT * FROM panels
       WHERE guild=$1
       AND active
       ORDER BY created DESC`,

      gid,
    )

  async function savePanel(p, user, source) {
    return transaction(async (one, conn) => {
      const live = await one(
        `SELECT id FROM servers
         WHERE id=$1
         AND active
         FOR SHARE`,

        p.guild,
      )

      check(live, 'Server disconnected.', 409)

      await one(
        `INSERT INTO panels(
          id,
          guild,
          channel,
          message,
          support_role,
          usage_role,
          title,
          description,
          button,
          color,
          creator,
          active
        )
        VALUES(
          $1,$2,$3,$4,$5,$6,
          $7,$8,$9,$10,$11,true
        )`,

        p.id,
        p.guild,
        p.channel,
        p.message,
        p.support_role,
        p.usage_role,
        p.title,
        p.description,
        p.button,
        p.color,
        user.id,
      )

      await event(
        p.guild,
        user,

        'Published panel in #' + p.channel + ' · Support ' + p.support_role + ' · Usage ' + p.usage_role,

        source,
        null,
        conn,
      )
    })
  }

  // ================================================
  // DISABLE PANEL
  // ================================================

  async function disable(gid, user, id) {
    check(user.manage)

    return transaction(async (one, conn) => {
      const p = await one(
        `UPDATE panels
         SET active=false
         WHERE guild=$1
         AND id=$2
         AND active
         RETURNING *`,

        gid,
        id,
      )

      check(p, 'Panel is no longer active.', 404)

      await event(gid, user, 'Disabled panel in #' + p.channel, 'Website', null, conn)

      return p
    })
  }

  // ================================================
  // DISCONNECT SERVER
  // ================================================

  const plans = planStore(pool, transaction, event, env)

  async function disconnect(gid) {
    await transaction(async (one, conn) => {
      await one(
        `UPDATE servers
         SET active=false,channel=NULL
         WHERE id=$1`,

        gid,
      )

      await one(
        `UPDATE panels
         SET active=false
         WHERE guild=$1`,

        gid,
      )

      await event(gid, { name: 'Ticketly' }, 'Bot removed', 'Bot', null, conn)
    })
    plans.invalidate(gid)
  }

  // ================================================
  // TICKET AND SERVER ACTIONS
  // ================================================

  async function act(gid, user, action, body = {}, source = 'Website', panelContext = null) {
    let id = null
    let label
    let channel
    let receipt

    await transaction(async (one, conn) => {
      // ============================================
      // LINK SERVER
      // ============================================

      if (action === 'connect') {
        check(
          user.manage && source === 'Discord',

          'Use /link-bot in Discord.',
        )

        const linked = await one(
          `INSERT INTO servers(id)
           VALUES($1)
           ON CONFLICT(id)
           DO UPDATE SET active=true
           WHERE NOT servers.active
           RETURNING id`,

          gid,
        )

        check(linked, 'Already linked.', 409)

        label = 'Connected server'
      } else {
        const lock = ['open', 'settings'].includes(action) ? 'FOR UPDATE' : 'FOR SHARE'

        const server = await one(
          `SELECT * FROM servers
           WHERE id=$1 AND active ${lock}`,

          gid,
        )

        check(server, 'Connect this server first.', 409)

        channel = server.channel

        // ==========================================
        // SERVER SETTINGS
        // ==========================================

        if (action === 'settings') {
          check(user.manage)

          await one(
            `UPDATE servers SET
              channel=$1,
              support_role=$2,
              usage_role=$3,
              intake=$4,
              open_limit=$5,
              title=$6,
              description=$7,
              button=$8,
              color=$9
             WHERE id=$10`,

            body.channel,
            body.support_role,
            body.usage_role,
            body.intake,
            body.open_limit,
            body.title,
            body.description,
            body.button,
            body.color,
            gid,
          )

          const changed = Object.keys(body)
            .filter((k) => server[k] !== body[k])
            .join(', ')

          label = 'Updated settings' + (changed ? ' · ' + changed : '')

          // ==========================================
          // CREATE TICKET
          // ==========================================
        } else if (action === 'open') {
          check(server.intake, 'New tickets are paused for this server.', 409)

          let route = server

          if (panelContext) {
            check(source === 'Discord')

            route = await one(
              `SELECT * FROM panels
               WHERE guild=$1
               AND id=$2
               AND channel=$3
               AND message=$4
               AND active
               FOR SHARE`,

              gid,
              panelContext.id,
              panelContext.channel,
              panelContext.message,
            )

            check(route, 'This panel is no longer available.', 409)
          }

          check(
            !route.usage_role || hasRole(user, route.usage_role),

            'You need the configured usage role to open a ticket.',
          )

          check(route.support_role, 'A support role must be configured before opening tickets.', 409)

          if (server.open_limit) {
            const result = await one(
              `SELECT COUNT(*) AS n
               FROM tickets
               WHERE guild=$1
               AND owner=$2
               AND status!='Closed'`,

              gid,
              user.id,
            )

            check(Number(result.n) < server.open_limit, 'Your open ticket limit has been reached.', 409)
          }

          const plan = await readPlan(conn, gid)
          const options = activeSettings(plan.tier, plan.settings)
          const category = clean(body.category, 30)
          check(
            categories.includes(category) || options.categories?.items.includes(category),
            'Unknown category.',
            400,
          )
          if (options.cooldown) {
            const recent = await one(
              `SELECT 1 FROM tickets WHERE guild=$1 AND owner=$2
              AND created>now()-($3::int * interval '1 minute') LIMIT 1`,
              gid,
              user.id,
              options.cooldown.minutes,
            )
            check(!recent, 'Please wait before opening another ticket.', 429)
          }
          receipt = options.welcomeTicket?.message

          const created = await one(
            `INSERT INTO tickets(
              guild,
              owner,
              name,
              avatar,
              subject,
              category,
              support_role,
              panel_id,
              interaction_id
            )
            VALUES(
              $1,$2,$3,$4,$5,$6,$7,$8,$9
            )
            RETURNING id`,

            gid,
            user.id,
            user.name,
            user.avatar,
            clean(body.subject, 100),
            category,
            route.support_role,
            panelContext?.id,
            panelContext?.interaction,
          )

          id = created.id

          label = panelContext ? 'Opened ticket via panel' : 'Opened ticket'

          // ==========================================
          // EXISTING TICKET ACTIONS
          // ==========================================
        } else {
          id = number(body.id)

          const t = await one(
            `SELECT * FROM tickets
             WHERE guild=$1
             AND id=$2
             FOR UPDATE`,

            gid,
            id,
          )

          check(
            t && (supports(user, t) || t.owner === user.id),

            'Ticket unavailable.',
            404,
          )

          check(t.status !== 'Closed', 'Ticket already closed.', 409)

          // ========================================
          // CLAIM TICKET
          // ========================================

          if (action === 'claim') {
            check(supports(user, t), 'Only support staff can claim tickets.', 403)

            check(!t.agent_id && !t.agent, 'This ticket is already claimed.', 409)

            await one(
              `UPDATE tickets SET
                status='In progress',
                agent=$1,
                agent_id=$2
               WHERE id=$3`,

              user.name,
              user.id,
              id,
            )

            label = 'Claimed ticket'

            // ========================================
            // CLOSE TICKET
            // ========================================
          } else if (action === 'close') {
            check(supports(user, t), 'Only support staff can close tickets.', 403)

            await one(
              `UPDATE tickets
               SET status='Closed',urgent=false
               WHERE id=$1`,

              id,
            )

            label = 'Closed ticket'

            // ========================================
            // REPLY TO TICKET
            // ========================================
          } else {
            check(action === 'reply', 'Unknown action.', 400)

            label = 'Replied to ticket'
          }
        }

        // ==========================================
        // SAVE MESSAGE
        // ==========================================

        if (action === 'open' || action === 'reply') {
          await one(
            `INSERT INTO messages(
              ticket,
              author,
              name,
              avatar,
              text,
              source
            )
            VALUES($1,$2,$3,$4,$5,$6)`,

            id,
            user.id,
            user.name,
            user.avatar,
            clean(body.text, 1800),
            source,
          )
          if (receipt) {
            await one(
              `INSERT INTO messages(ticket,author,name,text,source)
              VALUES($1,'ticketly','Ticketly',$2,'Bot')`,
              id,
              receipt,
            )
          }
        }
      }

      await event(gid, user, label, source, id, conn)
    })

    // ==============================================
    // DISCORD NOTIFICATION
    // ==============================================

    if (action === 'connect') plans.invalidate(gid)
    if (channel && id) {
      try {
        await notify(gid, channel, label, id)
      } catch {
        await event(gid, { name: 'Ticketly' }, 'Notification failed', 'Bot', id).catch(() => {})
      }
    }

    return { id }
  }

  // ================================================
  // STAFF TICKET TOOLS

  async function applyTool(gid, actor, id, tool, body) {
    await transaction(async (one, conn) => {
      const guild = await one('SELECT * FROM servers WHERE id=$1 AND active FOR UPDATE', gid)
      check(guild, 'Server not linked.')
      const { tier, settings } = await readPlan(conn, gid)
      check(activeSettings(tier, settings)[tool], 'Feature disabled.')
      const t = await one('SELECT * FROM tickets WHERE guild=$1 AND id=$2 FOR UPDATE', gid, id)
      check(t && supports(actor, t), 'Support staff only.')
      let label
      if (tool === 'priority') {
        check(typeof body?.urgent === 'boolean', 'Choose a priority.', 400)
        check(t.status !== 'Closed', 'Ticket is closed.', 409)
        await one('UPDATE tickets SET urgent=$1 WHERE id=$2', body.urgent, id)
        label = body.urgent ? 'Marked urgent' : 'Cleared priority'
      } else if (tool === 'notes') {
        await one(
          'INSERT INTO ticketly_notes(ticket,author,name,body) VALUES($1,$2,$3,$4)',
          id,
          actor.id,
          actor.name,
          clean(body?.text, 1500),
        )
        label = 'Added a private note'
      } else {
        check(tool === 'reopen' && t.status === 'Closed', 'Ticket is not closed.', 409)
        check(guild.intake, 'Ticket intake is paused.', 409)
        if (guild.open_limit) {
          const { n } = await one(
            "SELECT count(*) AS n FROM tickets WHERE guild=$1 AND owner=$2 AND status!='Closed'",
            gid,
            t.owner,
          )
          check(Number(n) < guild.open_limit, 'Member ticket limit reached.', 409)
        }
        await one(
          "UPDATE tickets SET status='Open', agent=NULL, agent_id=NULL, urgent=false WHERE id=$1",
          id,
        )
        label = 'Reopened ticket'
      }
      await event(gid, actor, label, 'Website', id, conn)
    })
  }

  // PUBLIC STORE METHODS
  // ================================================

  return {
    all,
    plans,
    applyTool,
    event,
    enabled,

    list,
    ticket,
    messages,

    isSupport,
    supportTickets,

    act,

    savePanel,
    disable,
    panel,
    panels,

    disconnect,
  }
}
