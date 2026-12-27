import { linkStatus } from './linking.js'
import express from 'express'
import session from 'express-session'
import pgSession from 'connect-pg-simple'
import { randomBytes } from 'node:crypto'

import {
  actorFor,
  check,
  hasAdmin,
  hasRole,
  optionsFor,
  validateSettings,
} from './access.js'

import {
  publishPanel,
  disablePanel,
  panelURL,
} from './panels.js'

const SessionStore = pgSession(session)
const base = 'https://discord.com/api/v10'
const authorize = 'https://discord.com/oauth2/authorize?'

const shape = ({ id, username, avatar }) => ({
  id,
  name: username,
  avatar: avatar
    ? 'https://cdn.discordapp.com/avatars/' +
      id +
      '/' +
      avatar +
      '.png'
    : null,
})

const method = (s, op) =>
  new Promise((resolve, reject) =>
    s[op]((e) => (e ? reject(e) : resolve())),
  )

export function createApp({
  pool,
  db,
  env,
  guildFor,
  online,
  request = fetch,
}) {
  const app = express()

  // ==========================================
  // ORIGIN CONFIGURATION
  // ==========================================

  const origin = new URL(env.APP_URL).origin
  const allowedOrigins = new Set([origin])

  const production =
    (env.NODE_ENV || process.env.NODE_ENV) === 'production'

  const codespace = process.env.CODESPACE_NAME

  // GitHub Codespaces development support.
  if (codespace && !production) {
    const domain =
      process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ||
      'app.github.dev'

    allowedOrigins.add(
      `https://${codespace}-5173.${domain}`,
    )

    allowedOrigins.add('http://localhost:5173')
  }

  // Load additional explicitly trusted origins.
  for (const value of [
    env.ALLOWED_ORIGINS,
    process.env.ALLOWED_ORIGINS,
  ]) {
    for (const entry of String(value || '').split(',')) {
      if (!entry.trim()) continue

      const url = new URL(entry.trim())

      if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error('Invalid ALLOWED_ORIGINS protocol')
      }

      if (
        production &&
        ['localhost', '127.0.0.1', '[::1]'].includes(
          url.hostname,
        )
      ) {
        continue
      }

      allowedOrigins.add(url.origin)
    }
  }

  const client_id = env.DISCORD_CLIENT_ID
  const redirect_uri = origin + '/api/callback'
  const secure = origin.startsWith('https://')

  console.log('[Ticketly] origin-fix-v3', {
    origin,
    allowedOrigins: [...allowedOrigins],
  })

  app.disable('x-powered-by')
  app.set('trust proxy', 1)

  // ==========================================
  // SECURITY MIDDLEWARE
  // ==========================================

  app.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    res.set('Referrer-Policy', 'no-referrer')
    res.set('X-Ticketly-Revision', 'origin-fix-v3')

    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
        req.method,
      )
    ) {
      const receivedOrigin = req.get('origin')

      const validOrigin =
        allowedOrigins.has(receivedOrigin)

      const validJSON = Boolean(
        req.is('application/json'),
      )

      const fetchSite = req.get('sec-fetch-site')

      // Reject cross-site browser mutations.
      if (fetchSite === 'cross-site') {
        return res.status(403).json({
          error: 'Cross-site request rejected.',
          code: 'CROSS_SITE',
        })
      }

      console.log('[Ticketly Security]', {
        path: req.path,
        receivedOrigin,
        expectedOrigin: origin,
        contentType: req.get('content-type'),
        validOrigin,
        validJSON,
      })

      if (!validOrigin) {
        return res.status(403).json({
          error: 'Origin mismatch.',
          code: 'ORIGIN_MISMATCH',
        })
      }

      if (!validJSON) {
        return res.status(415).json({
          error: 'Invalid content type.',
          code: 'INVALID_CONTENT_TYPE',
        })
      }
    }

    next()
  })

  // ==========================================
  // HEALTH CHECK
  // ==========================================

  app.get('/api/health', async (req, res) => {
    await db.all('SELECT 1')

    res.json({
      ok: true,
      bot: online(),
    })
  })

  // ==========================================
  // JSON PARSER
  // ==========================================

  app.use(
    express.json({
      limit: '20kb',
    }),
  )

  // ==========================================
  // SESSION CONFIGURATION
  // ==========================================

  app.use(
    session({
      store: new SessionStore({
        pool,
        createTableIfMissing: true,
      }),

      name: 'ticketly.sid',
      secret: env.SESSION_SECRET,

      resave: false,
      saveUninitialized: false,

      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure,
        maxAge: 8 * 3600000,
      },
    }),
  )

  // ==========================================
  // DISCORD LOGIN
  // ==========================================

  app.get('/api/login', (req, res) => {
    const state = randomBytes(32).toString('hex')

    const target = String(req.query.server || '')
    const ticket = String(req.query.ticket || '')

    req.session.oauth = {
      state,
      started: Date.now(),

      ticket: /^\d{1,10}$/.test(ticket)
        ? ticket
        : '',

      target: /^\d{1,22}$/.test(target)
        ? target
        : '',
    }

    res.redirect(
      authorize +
        new URLSearchParams({
          client_id,
          redirect_uri,
          state,
          scope: 'identify guilds',
          response_type: 'code',
        }),
    )
  })

  // ==========================================
  // DISCORD OAUTH CALLBACK
  // ==========================================

  app.get('/api/callback', async (req, res) => {
    const s = req.session.oauth

    delete req.session.oauth

    if (
      !s ||
      s.state !== req.query.state ||
      Date.now() - s.started > 600000 ||
      typeof req.query.code !== 'string'
    ) {
      await db.event(
        null,
        { name: 'Guest' },
        'Authorization denied',
      )

      return res.redirect(origin + '/?denied')
    }

    await method(req.session, 'regenerate')

    try {
      const call = async (path, options) => {
        const response = await request(
          base + path,
          {
            ...options,
            signal: AbortSignal.timeout(10000),
          },
        )

        check(
          response.ok,
          'Discord did not authorize the request.',
          502,
        )

        return response.json()
      }

      const token = await call('/oauth2/token', {
        method: 'POST',

        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id,
          client_secret: env.DISCORD_CLIENT_SECRET,
          code: req.query.code,
          redirect_uri,
        }),
      })

      const options = {
        headers: {
          Authorization:
            'Bearer ' + token.access_token,
        },
      }

      const user = shape(
        await call('/users/@me', options),
      )

      const groups = await call(
        '/users/@me/guilds?limit=200',
        options,
      )

      const guilds = groups.map((g) => ({
        id: g.id,
        name: g.name,

        icon: g.icon
          ? 'https://cdn.discordapp.com/icons/' +
            g.id +
            '/' +
            g.icon +
            '.png'
          : null,

        manage:
          !!g.owner ||
          !!(BigInt(g.permissions || 0) & 40n),
      }))

      const created = await db.all(
        'INSERT INTO accounts(id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',
        user.id,
        user.name,
      )

      if (created.length) {
        await db.event(
          null,
          user,
          'Registered account',
        )
      } else {
        await db.all(
          'UPDATE accounts SET name=$2 WHERE id=$1',
          user.id,
          user.name,
        )
      }

      await db.event(
        null,
        user,
        'Signed in',
      )

      Object.assign(req.session, {
        user,
        guilds,
      })

      await method(req.session, 'save')

      res.redirect(
        origin +
          '/' +
          (
            s.target
              ? '?server=' +
                s.target +
                (
                  s.ticket
                    ? '&ticket=' + s.ticket
                    : ''
                )
              : ''
          ),
      )
    } catch {
      await db.event(
        null,
        { name: 'Guest' },
        'Discord sign-in failed',
      )

      res.redirect(origin + '/?denied')
    }
  })

  // ==========================================
  // LOGOUT
  // ==========================================

  app.post('/api/logout', async (req, res) => {
    const user = req.session.user

    await method(req.session, 'destroy')

    res.clearCookie('ticketly.sid', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure,
    })

    if (user) {
      await db.event(
        null,
        user,
        'Signed out',
      )
    }

    return res.json({
      ok: true,
    })
  })

  // ==========================================
  // ACCOUNT ACTIVITY
  // ==========================================

  app.get('/api/account', async (req, res) => {
    check(
      req.session.user,
      'Please sign in.',
      401,
    )

    res.json(
      await db.all(
        'SELECT action,created FROM events WHERE guild IS NULL AND actor=$1 ORDER BY id DESC LIMIT 50',
        req.session.user.id,
      ),
    )
  })

  // ==========================================
  // DISCORD SERVER LINKING
  // ==========================================

  app.get('/api/link-status', linkStatus)

  app.post('/api/g/:gid/connect', (req, res) => {
    res.status(410).json({
      error: 'Use /get-key and /link-bot in Discord.',
    })
  })

  // ==========================================
  // CURRENT USER AND CONNECTED SERVERS
  // ==========================================

  app.get('/api/me', async (req, res) => {
    const { user, guilds } = req.session

    if (!user) {
      return res.json({
        user: null,
      })
    }

    const ids = new Set(
      (
        await db.all(
          'SELECT id FROM servers WHERE active AND id=ANY($1::text[])',
          guilds.map((g) => g.id),
        )
      ).map((x) => x.id),
    )

    const groups = guilds.map((g) => ({
      ...g,

      connected: ids.has(g.id),
      admin: hasAdmin(guildFor(g.id)),
      bot: !!guildFor(g.id),

      invite:
        authorize +
        new URLSearchParams({
          client_id,
          scope: 'bot applications.commands',
          permissions: '8',
          guild_id: g.id,
          disable_guild_select: 'true',
          integration_type: '0',
        }),
    }))

    res.json({
      user,
      online: online(),
      guilds: groups,
    })
  })

  // ==========================================
  // SERVER AUTHORIZATION MIDDLEWARE
  // ==========================================

  app.use('/api/g/:gid', async (req, res, next) => {
    const { user, guilds } = req.session

    check(
      user,
      'Please sign in.',
      401,
    )

    const { gid } = req.params

    check(
      guilds.some((g) => g.id === gid),
    )

    const guild = guildFor(gid)

    check(
      guild,
      'Bot unavailable. Refresh the server list.',
      503,
    )

    check(
      hasAdmin(guild),
      'Ticketly needs Administrator (8). Ask a manager to update its bot role.',
      409,
    )

    // Always fetch live Discord permissions.
    const member = await guild.members
      .fetch({
        user: user.id,
        force: true,
      })
      .catch((e) => {
        if (
          e.code === 10007 ||
          e.code === 10013
        ) {
          return null
        }

        throw e
      })

    check(
      member,
      'You are no longer a member of this server.',
    )

    const actor = actorFor(user, member)
    const server = await db.enabled(gid)

    check(
      server,
      'Use /get-key and /link-bot in Discord first.',
      409,
    )

    Object.assign(req, {
      actor,
      gid,
      guild,
      member,
      server,
    })

    next()
  })

  // ==========================================
  // SERVER OVERVIEW
  // ==========================================

  app.get('/api/g/:gid', async (req, res) => {
    const { actor, gid, server } = req

    const tickets = await db.list(
      gid,
      actor,
    )

    const events = actor.manage
      ? await db.all(
          'SELECT * FROM events WHERE guild=$1 ORDER BY id DESC LIMIT 500',
          gid,
        )
      : []

    res.json({
      tickets,
      events,

      manage: actor.manage,
      intake: server.intake,

      mayOpen:
        server.intake &&
        (
          !server.usage_role ||
          hasRole(actor, server.usage_role)
        ),

      open_limit: server.open_limit,
    })
  })

  // ==========================================
  // SERVER CONFIGURATION
  // ==========================================

  app.get('/api/g/:gid/config', async (req, res) => {
    check(req.actor.manage)

    const panels = (
      await db.panels(req.gid)
    ).map((p) => ({
      ...p,
      url: panelURL(p),
    }))

    res.json({
      settings: req.server,
      panels,
      ...optionsFor(req.guild, req.member),
    })
  })

  // ==========================================
  // PUBLISH TICKET PANEL
  // ==========================================

  app.post('/api/g/:gid/panels', async (req, res) => {
    check(req.actor.manage)

    res.json(
      await publishPanel({
        guild: req.guild,
        member: req.member,
        actor: req.actor,
        db,
        input: req.body || {},
        source: 'Website',
      }),
    )
  })

  // ==========================================
  // DISABLE TICKET PANEL
  // ==========================================

  app.post(
    '/api/g/:gid/panels/:id/disable',
    async (req, res) => {
      res.json(
        await disablePanel(
          req.guild,
          req.actor,
          req.params.id,
          db,
        ),
      )
    },
  )

  // ==========================================
  // EXPORT ACTIVITY LOGS
  // ==========================================

  app.get('/api/g/:gid/events', async (req, res) => {
    check(req.actor.manage)

    await db.event(
      req.gid,
      req.actor,
      'Exported activity log',
    )

    res.json(
      await db.all(
        'SELECT * FROM events WHERE guild=$1 ORDER BY id DESC',
        req.gid,
      ),
    )
  })

  // ==========================================
  // TICKET MESSAGES
  // ==========================================

  app.get(
    '/api/g/:gid/messages/:id',
    async (req, res) => {
      res.json(
        await db.messages(
          req.gid,
          req.actor,
          req.params.id,
        ),
      )
    },
  )

  // ==========================================
  // TICKET ACTIONS AND SERVER SETTINGS
  // ==========================================

  app.post('/api/g/:gid/:action', async (req, res) => {
    const { action } = req.params

    check(
      req.body &&
        [
          'open',
          'reply',
          'claim',
          'close',
          'settings',
        ].includes(action),

      'Unknown request.',
      400,
    )

    if (action === 'settings') {
      check(
        req.actor.manage,
        'You need server management permissions to save settings.',
        403,
      )
    }

    const body =
      action === 'settings'
        ? validateSettings(
            req.body,
            req.guild,
            req.member,
          )
        : req.body

    res.json(
      await db.act(
        req.gid,
        req.actor,
        action,
        body,
      ),
    )
  })

  // ==========================================
  // GLOBAL ERROR HANDLER
  // ==========================================

  app.use((err, req, res, next) => {
    const status =
      err.publicStatus ||
      (
        err.type === 'entity.parse.failed'
          ? 400
          : err.type === 'entity.too.large'
            ? 413
            : 500
      )

    if (req.actor && req.method === 'POST') {
      db.event(
        req.gid,
        req.actor,
        'Change rejected (' + status + ')',
      ).catch(() => {})
    }

    if (status >= 500) {
      console.error(
        'API request failed',
        status,
        err.code || err.name,
      )
    }

    if (res.headersSent) {
      return next(err)
    }

    res.status(status).json({
      error: err.publicStatus
        ? err.message
        : 'Unable to process this request. Please try again.',
    })
  })

  return app
}