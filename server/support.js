import express from 'express'

import {
  actorFor,
  check,
  hasAdmin,
  hasRole,
  supports,
  canReadTicket,
  clean,
} from './access.js'

function publicTicket(ticket) {
  const {
    interaction_id,
    ...safe
  } = ticket

  return {
    ...safe,
  }
}

function validateId(id) {
  check(
    /^\d{1,10}$/.test(String(id)) &&
    Number(id) > 0 &&
    Number(id) < 2147483648,

    'Invalid ticket ID.',
    400,
  )

  return Number(id)
}

export function supportRouter({
  db,
  guildFor,
  online,
}) {
  const router = express.Router()

  // Require Discord authentication for all routes.
  router.use((req, res, next) => {
    check(
      req.session.user,
      'Please sign in.',
      401,
    )

    next()
  })

  async function context(req, gid) {
    const user = req.session.user

    check(
      /^\d{1,22}$/.test(gid),
      'Invalid server ID.',
      400,
    )

    check(
      online(),
      'The Discord bot is currently offline.',
      503,
    )

    const guild = guildFor(gid)

    check(
      guild,
      'Server unavailable.',
      404,
    )

    const server = await db.enabled(gid)

    check(
      server,
      'This server is not connected.',
      404,
    )

    check(
      hasAdmin(guild),
      'The bot is missing required permissions.',
      409,
    )

    // Always verify current Discord membership and roles.
    const member = await guild.members.fetch({
      user: user.id,
      force: true,
    }).catch(e => {
      if (e.code === 10007 || e.code === 10013) {
        return null
      }

      throw e
    })

    check(
      member,
      'You are not a member of this server.',
      403,
    )

    return {
      guild,
      server,
      actor: actorFor(user, member),
    }
  }

  async function staffAccess(gid, actor, server) {
    if (hasRole(actor, server.support_role)) {
      return true
    }

    const rows = await db.all(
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
      actor.roles || [],
    )

    return rows.length > 0
  }

  async function openTickets(gid, actor) {
    const rows = await db.all(
      `SELECT * FROM tickets
       WHERE guild=$1
       AND status!='Closed'
       AND support_role=ANY($2::text[])
       ORDER BY created DESC`,

      gid,
      actor.roles || [],
    )

    return rows.map(publicTicket)
  }

  async function getTicket(gid, id, actor) {
    const rows = await db.all(
      `SELECT * FROM tickets
       WHERE guild=$1 AND id=$2`,

      gid,
      validateId(id),
    )

    const ticket = rows[0]

    check(
      canReadTicket(actor, ticket),
      'Ticket unavailable.',
      404,
    )

    return ticket
  }

  // ==================================================
  // SERVERS THE USER SUPPORTS
  // ==================================================

  router.get('/servers', async (req, res) => {
    check(
      online(),
      'The Discord bot is currently offline.',
      503,
    )

    const groups = req.session.guilds || []

    const connected = await db.all(
      `SELECT id FROM servers
       WHERE active
       AND id=ANY($1::text[])`,

      groups.map(g => g.id),
    )

    const servers = []

    for (const entry of connected) {
      try {
        const {
          guild,
          actor,
          server,
        } = await context(req, entry.id)

        if (
          !await staffAccess(
            entry.id,
            actor,
            server,
          )
        ) {
          continue
        }

        const tickets = await openTickets(
          entry.id,
          actor,
        )

        servers.push({
          id: guild.id,

          name: guild.name,

          icon: guild.icon,

          openTickets: tickets.length,
        })
      } catch (e) {
        if (
          [403, 404, 409].includes(e.publicStatus)
        ) {
          continue
        }

        throw e
      }
    }

    res.json({
      servers,
    })
  })

  // ==================================================
  // SERVER SUPPORT WORKSPACE
  // ==================================================

  router.get('/:gid/tickets', async (req, res) => {
    const { gid } = req.params

    const {
      guild,
      actor,
      server,
    } = await context(req, gid)

    check(
      await staffAccess(gid, actor, server),
      'You do not have a support role in this server.',
      403,
    )

    res.json({
      server: {
        id: guild.id,
        name: guild.name,
        icon: guild.icon,
      },

      tickets: await openTickets(gid, actor),
    })
  })

  // ==================================================
  // INDIVIDUAL CHATROOM
  // ==================================================

  router.get(
    '/:gid/thread/:id',
    async (req, res) => {
      const { gid, id } = req.params

      const { actor } = await context(req, gid)

      const ticket = await getTicket(
        gid,
        id,
        actor,
      )

      const messages = await db.messages(
        gid,
        actor,
        ticket.id,
      )

      res.json({
        ticket: publicTicket(ticket),

        messages,

        staff: supports(actor, ticket),
      })
    },
  )

  // ==================================================
  // REPLY / CLAIM / CLOSE
  // ==================================================

  router.post(
    '/:gid/thread/:id/:action',
    async (req, res) => {
      const {
        gid,
        id,
        action,
      } = req.params

      check(
        ['reply', 'claim', 'close'].includes(action),
        'Unknown ticket action.',
        400,
      )

      const { actor } = await context(req, gid)

      const ticket = await getTicket(
        gid,
        id,
        actor,
      )

      check(
        ticket.status !== 'Closed',
        'This ticket is closed.',
        409,
      )

      if (
        action === 'claim' ||
        action === 'close'
      ) {
        check(
          supports(actor, ticket),
          'Only authorized support staff can perform this action.',
          403,
        )
      }

      const body = {
        id: ticket.id,
      }

      if (action === 'reply') {
        body.text = clean(
          req.body?.text,
          1800,
        )
      }

      const result = await db.act(
        gid,
        actor,
        action,
        body,
        'Website',
      )

      res.json({
        ok: true,
        id: result.id,
      })
    },
  )

  return router
}