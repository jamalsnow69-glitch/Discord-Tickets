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

import { supportRouter } from './support.js'

// ==================================================
// CONFIGURATION
// ==================================================

const SessionStore = pgSession(session)

const base = 'https://discord.com/api/v10'

const authorize =
  'https://discord.com/oauth2/authorize?'

// ==================================================
// USER HELPERS
// ==================================================

const shape = ({ id, username, avatar }) => ({
  id,

  name: username,

  avatar: avatar
    ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png`
    : null,
})

const method = (s, op) =>
  new Promise((resolve, reject) =>
    s[op](e => e ? reject(e) : resolve()),
  )

// ==================================================
// SAFE OAUTH REDIRECTS
// ==================================================

function safeReturnPath(value, origin) {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return null
  }

  try {
    const target = new URL(value, origin)

    if (target.origin !== origin) {
      return null
    }

    const allowed =
      target.pathname === '/' ||
      target.pathname === '/tickets' ||
      /^\/server\/\d{1,22}\/tickets\/?$/
        .test(target.pathname) ||
      /^\/server\/\d{1,22}\/thread\/\d{1,10}\/?$/
        .test(target.pathname)

    if (!allowed) {
      return null
    }

    return (
      target.pathname +
      target.search +
      target.hash
    )
  } catch {
    return null
  }
}

function oauthDestination(s, origin) {
  const target = safeReturnPath(
    s?.returnTo,
    origin,
  )

  if (target) {
    return target
  }

  if (s?.target && s?.ticket) {
    return `/server/${s.target}/thread/${s.ticket}`
  }

  if (s?.target) {
    return '/?server=' + s.target
  }

  return '/'
}

// ==================================================
// CREATE EXPRESS APPLICATION
// ==================================================

export function createApp({
  pool,
  db,
  env,
  guildFor,
  online,
  request = fetch,
}) {
  const app = express()

  // ================================================
  // ORIGIN CONFIGURATION
  // ================================================

  const origin = new URL(env.APP_URL).origin

  const allowedOrigins = new Set([origin])

  const production =
    (env.NODE_ENV || process.env.NODE_ENV) ===
    'production'

  const codespace = process.env.CODESPACE_NAME

  if (codespace && !production) {
    const domain =
      process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ||
      'app.github.dev'

    allowedOrigins.add(
      `https://${codespace}-5173.${domain}`,
    )

    allowedOrigins.add(
      'http://localhost:5173',
    )
  }

  for (const value of [
    env.ALLOWED_ORIGINS,
    process.env.ALLOWED_ORIGINS,
  ]) {
    for (const entry of String(value || '').split(',')) {
      if (!entry.trim()) continue

      const url = new URL(entry.trim())

      if (
        !['http:', 'https:'].includes(url.protocol)
      ) {
        throw new Error(
          'Invalid ALLOWED_ORIGINS protocol',
        )
      }

      if (
        production &&
        [
          'localhost',
          '127.0.0.1',
          '[::1]',
        ].includes(url.hostname)
      ) {
        continue
      }

      allowedOrigins.add(url.origin)
    }
  }

  const client_id = env.DISCORD_CLIENT_ID

  const redirect_uri =
    origin + '/api/callback'

  const secure = origin.startsWith('https://')

  console.log('[Ticketly] support-workspace-v1', {
    origin,
    allowedOrigins: [...allowedOrigins],
    redirect_uri,
  })

  app.disable('x-powered-by')

  app.set('trust proxy', 1)

  // ================================================
  // SECURITY MIDDLEWARE
  // ================================================

  app.use((req, res, next) => {
    res.set(
      'Cache-Control',
      'private, no-store',
    )

    res.set(
      'Referrer-Policy',
      'no-referrer',
    )

    res.set(
      'X-Content-Type-Options',
      'nosniff',
    )

    res.set(
      'X-Frame-Options',
      'DENY',
    )

    res.set(
      'X-Ticketly-Revision',
      'support-workspace-v1',
    )

    const mutation = [
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
    ].includes(req.method)

    if (mutation) {
      const receivedOrigin = req.get('origin')

      const validOrigin =
        allowedOrigins.has(receivedOrigin)

      const validJSON = Boolean(
        req.is('application/json'),
      )

      const fetchSite = req.get('sec-fetch-site')

      if (fetchSite === 'cross-site') {
        return res.status(403).json({
          error: 'Cross-site request rejected.',
          code: 'CROSS_SITE',
        })
      }

      if (!validOrigin) {
        console.warn('[Ticketly Security]', {
          path: req.path,
          receivedOrigin,
          expectedOrigin: origin,
        })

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

  // ================================================
  // HEALTH CHECK
  // ================================================

  app.get('/api/health', async (req, res) => {
    await db.all('SELECT 1')

    res.json({
      ok: true,
      bot: online(),
    })
  })

  // ================================================
  // JSON PARSER
  // ================================================

  app.use(
    express.json({
      limit: '20kb',
    }),
  )

  // ================================================
  // POSTGRESQL SESSION CONFIGURATION
  // ================================================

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
        path: '/',
      },
    }),
  )

  // ================================================
  // DISCORD LOGIN
  // ================================================

  app.get('/api/login', async (req, res) => {
    const state =
      randomBytes(32).toString('hex')

    const target = String(
      req.query.server || '',
    )

    const ticket = String(
      req.query.ticket || '',
    )

    req.session.oauth = {
      state,

      started: Date.now(),

      returnTo: safeReturnPath(
        req.query.returnTo,
        origin,
      ),

      target: /^\d{1,22}$/.test(target)
        ? target
        : '',

      ticket: /^\d{1,10}$/.test(ticket)
        ? ticket
        : '',
    }

    // Persist OAuth state before leaving Ticketly.
    await method(req.session, 'save')

    return res.redirect(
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

  // ================================================
  // DISCORD OAUTH CALLBACK
  // ================================================

  app.get('/api/callback', async (req, res) => {
    const s = req.session.oauth

    delete req.session.oauth

    if (
      !s ||
      s.state !== req.query.state ||
      Date.now() - s.started > 600000 ||
      typeof req.query.code !== 'string'
    ) {
      await method(req.session, 'save')

      await db.event(
        null,
        { name: 'Guest' },
        'Authorization denied',
      ).catch(() => {})

      return res.redirect(
        origin + '/?denied',
      )
    }

    // Prevent session fixation.
    await method(
      req.session,
      'regenerate',
    )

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

      // ============================================
      // EXCHANGE AUTHORIZATION CODE
      // ============================================

      const token = await call(
        '/oauth2/token',

        {
          method: 'POST',

          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id,

            client_secret:
              env.DISCORD_CLIENT_SECRET,

            code: req.query.code,

            redirect_uri,
          }),
        },
      )

      check(
        token.access_token,
        'Discord did not return an access token.',
        502,
      )

      const options = {
        headers: {
          Authorization:
            'Bearer ' + token.access_token,
        },
      }

      // ============================================
      // GET DISCORD USER
      // ============================================

      const user = shape(
        await call(
          '/users/@me',
          options,
        ),
      )

      // ============================================
      // GET DISCORD SERVERS
      // ============================================

      const groups = []

      let after = null

      do {
        const query = new URLSearchParams({
          limit: '200',
        })

        if (after) {
          query.set('after', after)
        }

        const page = await call(
          '/users/@me/guilds?' +
            query.toString(),

          options,
        )

        check(
          Array.isArray(page),
          'Unable to retrieve Discord servers.',
          502,
        )

        groups.push(...page)

        if (page.length < 200) {
          break
        }

        const next = page[page.length - 1].id

        if (next === after) {
          break
        }

        after = next
      } while (groups.length < 1000)

      const guilds = groups.map(g => ({
        id: g.id,

        name: g.name,

        icon: g.icon
          ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`
          : null,

        manage:
          Boolean(g.owner) ||
          Boolean(
            BigInt(g.permissions || 0) & 40n,
          ),
      }))

      // ============================================
      // REGISTER OR UPDATE ACCOUNT
      // ============================================

      const created = await db.all(
        `INSERT INTO accounts(id,name)
         VALUES($1,$2)
         ON CONFLICT DO NOTHING
         RETURNING id`,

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
          `UPDATE accounts
           SET name=$2
           WHERE id=$1`,

          user.id,
          user.name,
        )
      }

      await db.event(
        null,
        user,
        'Signed in',
      )

      // ============================================
      // CREATE AUTHENTICATED SESSION
      // ============================================

      Object.assign(req.session, {
        user,
        guilds,
      })

      await method(
        req.session,
        'save',
      )

      // Return to the requested ticket or workspace.
      const destination = oauthDestination(
        s,
        origin,
      )

      return res.redirect(
        origin + destination,
      )
    } catch (e) {
      console.error(
        '[Ticketly OAuth]',
        e.code || e.name,
      )

      await method(
        req.session,
        'destroy',
      ).catch(() => {})

      await db.event(
        null,
        { name: 'Guest' },
        'Discord sign-in failed',
      ).catch(() => {})

      return res.redirect(
        origin + '/?denied',
      )
    }
  })

  // ================================================
  // LOGOUT
  // ================================================

  app.post('/api/logout', async (req, res) => {
    const user = req.session.user

    await method(
      req.session,
      'destroy',
    )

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
      ).catch(() => {})
    }

    return res.json({
      ok: true,
    })
  })

  // ================================================
  // ACCOUNT ACTIVITY
  // ================================================

  app.get('/api/account', async (req, res) => {
    check(
      req.session.user,
      'Please sign in.',
      401,
    )

    return res.json(
      await db.all(
        `SELECT action,created
         FROM events
         WHERE guild IS NULL
         AND actor=$1
         ORDER BY id DESC
         LIMIT 50`,

        req.session.user.id,
      ),
    )
  })

  // ================================================
  // DISCORD SERVER LINKING
  // ================================================

  app.get(
    '/api/link-status',
    linkStatus,
  )

  app.post('/api/g/:gid/connect', (req, res) => {
    return res.status(410).json({
      error:
        'Use /get-key and /link-bot in Discord.',
    })
  })

  // ================================================
  // CURRENT USER AND CONNECTED SERVERS
  // ================================================

  app.get('/api/me', async (req, res) => {
    const {
      user,
      guilds = [],
    } = req.session

    if (!user) {
      return res.json({
        user: null,
      })
    }

    const ids = new Set(
      (
        await db.all(
          `SELECT id FROM servers
           WHERE active
           AND id=ANY($1::text[])`,

          guilds.map(g => g.id),
        )
      ).map(x => x.id),
    )

    const groups = guilds.map(g => ({
      ...g,

      connected: ids.has(g.id),

      admin: hasAdmin(
        guildFor(g.id),
      ),

      bot: Boolean(
        guildFor(g.id),
      ),

      invite:
        authorize +
        new URLSearchParams({
          client_id,

          scope:
            'bot applications.commands',

          permissions: '8',

          guild_id: g.id,

          disable_guild_select: 'true',

          integration_type: '0',
        }),
    }))

    return res.json({
      user,

      online: online(),

      guilds: groups,
    })
  })

  // ================================================
  // SUPPORT WORKSPACE ROUTER
  // ================================================
  //
  // GET  /api/support/servers
  // GET  /api/support/:gid/tickets
  // GET  /api/support/:gid/thread/:id
  // POST /api/support/:gid/thread/:id/reply
  // POST /api/support/:gid/thread/:id/claim
  // POST /api/support/:gid/thread/:id/close
  //
  // This router verifies live Discord membership
  // and support roles independently of the
  // server configuration dashboard.
  // ================================================

  app.use(
    '/api/support',

    supportRouter({
      db,
      guildFor,
      online,
    }),
  )

  // ================================================
  // SERVER AUTHORIZATION MIDDLEWARE
  // ================================================

  app.use('/api/g/:gid', async (req, res, next) => {
    const {
      user,
      guilds = [],
    } = req.session

    check(
      user,
      'Please sign in.',
      401,
    )

    const { gid } = req.params

    check(
      /^\d{1,22}$/.test(gid),
      'Invalid server ID.',
      400,
    )

    check(
      guilds.some(g => g.id === gid),
      'You do not have access to this server.',
      403,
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

    // ==============================================
    // LIVE DISCORD MEMBERSHIP
    // ==============================================

    const member = await guild.members
      .fetch({
        user: user.id,
        force: true,
      })
      .catch(e => {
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
      403,
    )

    const actor = actorFor(
      user,
      member,
    )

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

  // ================================================
  // SERVER OVERVIEW
  // ================================================

  app.get('/api/g/:gid', async (req, res) => {
    const {
      actor,
      gid,
      server,
    } = req

    const tickets = await db.list(
      gid,
      actor,
    )

    const events = actor.manage
      ? await db.all(
          `SELECT * FROM events
           WHERE guild=$1
           ORDER BY id DESC
           LIMIT 500`,

          gid,
        )
      : []

    return res.json({
      tickets,

      events,

      manage: actor.manage,

      support: await db.isSupport(
        gid,
        actor,
      ),

      intake: server.intake,

      mayOpen:
        server.intake &&
        Boolean(server.support_role) &&
        (
          !server.usage_role ||
          hasRole(
            actor,
            server.usage_role,
          )
        ),

      open_limit: server.open_limit,
    })
  })

  // ================================================
  // SERVER CONFIGURATION
  // ================================================

  app.get('/api/g/:gid/config', async (req, res) => {
    check(
      req.actor.manage,
      'You need Manage Server to access configuration.',
      403,
    )

    const panels = (
      await db.panels(req.gid)
    ).map(p => ({
      ...p,

      url: panelURL(p),
    }))

    return res.json({
      settings: req.server,

      panels,

      ...optionsFor(
        req.guild,
        req.member,
      ),
    })
  })

  // ================================================
  // PUBLISH TICKET PANEL
  // ================================================

  app.post('/api/g/:gid/panels', async (req, res) => {
    check(
      req.actor.manage,
      'You need Manage Server to publish panels.',
      403,
    )

    return res.json(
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

  // ================================================
  // DISABLE TICKET PANEL
  // ================================================

  app.post(
    '/api/g/:gid/panels/:id/disable',

    async (req, res) => {
      check(
        req.actor.manage,
        'You need Manage Server to disable panels.',
        403,
      )

      return res.json(
        await disablePanel(
          req.guild,
          req.actor,
          req.params.id,
          db,
        ),
      )
    },
  )

  // ================================================
  // EXPORT ACTIVITY LOGS
  // ================================================

  app.get('/api/g/:gid/events', async (req, res) => {
    check(
      req.actor.manage,
      'You need Manage Server to export activity logs.',
      403,
    )

    await db.event(
      req.gid,
      req.actor,
      'Exported activity log',
    )

    return res.json(
      await db.all(
        `SELECT * FROM events
         WHERE guild=$1
         ORDER BY id DESC`,

        req.gid,
      ),
    )
  })

  // ================================================
  // LEGACY TICKET MESSAGE ENDPOINT
  // ================================================
  //
  // Preserved for compatibility with the original
  // server configuration workspace.
  // ================================================

  app.get(
    '/api/g/:gid/messages/:id',

    async (req, res) => {
      return res.json(
        await db.messages(
          req.gid,
          req.actor,
          req.params.id,
        ),
      )
    },
  )

  // ================================================
  // TICKET ACTIONS AND SERVER SETTINGS
  // ================================================

  app.post(
    '/api/g/:gid/:action',

    async (req, res) => {
      const { action } = req.params

      check(
        req.body &&
        typeof req.body === 'object' &&
        !Array.isArray(req.body) &&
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

      return res.json(
        await db.act(
          req.gid,
          req.actor,
          action,
          body,
        ),
      )
    },
  )

  // ================================================
  // UNKNOWN API ROUTES
  // ================================================

  app.use('/api', (req, res) => {
    return res.status(404).json({
      error: 'API endpoint not found.',
      code: 'NOT_FOUND',
    })
  })

  // ================================================
  // GLOBAL ERROR HANDLER
  // ================================================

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

    if (
      req.actor &&
      req.method === 'POST'
    ) {
      db.event(
        req.gid,
        req.actor,
        'Change rejected (' + status + ')',
      ).catch(() => {})
    }

    if (status >= 500) {
      console.error(
        '[Ticketly API]',
        status,
        err.code || err.name,
      )
    }

    if (res.headersSent) {
      return next(err)
    }

    return res.status(status).json({
      error: err.publicStatus
        ? err.message
        : 'Unable to process this request. Please try again.',
    })
  })

  return app
}