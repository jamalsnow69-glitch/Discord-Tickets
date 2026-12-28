import { attachAutomation } from './automation.js'
import { activeSettings } from '../shared/features.js'
import { intentFlags } from './plans.js'
import { linkCommands, handleLink, clearGuildLinks } from './linking.js'

import {
  Client,
  GatewayIntentBits,
  Partials,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js'

import { check, validChannel, hasAdmin, actorFor } from './access.js'

import { panelCommand, publishPanel, handlePanel } from './panels.js'

export { validChannel } from './access.js'

// ==================================================
// DISCORD CLIENT
// ==================================================

const flags = intentFlags(process.env)
export const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildModeration,
    ...(flags.content ? [GatewayIntentBits.MessageContent] : []),
    ...(flags.members ? [GatewayIntentBits.GuildMembers] : []),
  ],
  partials: [Partials.GuildMember, Partials.Message],
})

const service = {
  name: 'Ticketly',
}

// ==================================================
// WEBSITE ROUTING
// ==================================================

export function threadURL(gid, id, url = process.env.APP_URL) {
  return new URL(`/server/${gid}/thread/${id}`, url).href
}

export function workspaceURL(gid, url = process.env.APP_URL) {
  return new URL(`/server/${gid}/tickets`, url).href
}

export function accessURL(url = process.env.APP_URL) {
  return new URL('/#tickets', url).href
}

export function threadButton(gid, id, url) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Open Ticket')
      .setStyle(ButtonStyle.Link)
      .setURL(threadURL(gid, id, url)),
  )
}

export function workspaceButton(gid, url) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Access Tickets')
      .setStyle(ButtonStyle.Link)
      .setURL(workspaceURL(gid, url)),
  )
}

// ==================================================
// COMMAND OPTIONS
// ==================================================

const ticketId = {
  type: 4,
  name: 'id',
  description: 'Ticket number',
  min_value: 1,
  required: true,
}

const body = {
  type: 3,
  name: 'message',
  description: 'Private ticket message',
  max_length: 1800,
  required: true,
}

// ==================================================
// SLASH COMMANDS
// ==================================================

export const commands = [
  ...linkCommands,

  panelCommand,

  { name: 'rank', description: 'Check your level and XP in this server' },
  { name: 'leaderboard', description: 'Show the ten highest XP scores in this server' },

  {
    name: 'ticket',
    description: 'Open a private support ticket',
    options: [
      {
        type: 3,
        name: 'subject',
        description: 'Issue summary',
        max_length: 100,
        required: true,
      },
      body,
    ],
  },

  {
    name: 'tickets',
    description: 'See recent tickets you can access',
  },

  {
    name: 'thread',
    description: 'Open your ticket chatroom',
    options: [ticketId],
  },

  {
    name: 'reply',
    description: 'Reply to a ticket',
    options: [ticketId, body],
  },

  {
    name: 'claim',
    description: 'Assign a ticket to yourself',
    options: [ticketId],
    default_member_permissions: null,
  },

  {
    name: 'close',
    description: 'Close a ticket',
    options: [ticketId],
  },
]

// ==================================================
// GUILD LOOKUP
// ==================================================

export const guildFor = (id) => (client.isReady() ? client.guilds.cache.get(id) : null)

// ==================================================
// DISCORD NOTIFICATIONS
// ==================================================

export async function notify(gid, channel, label, id) {
  const c = guildFor(gid)?.channels.cache.get(channel)

  check(validChannel(c), 'The configured ticket log channel is unavailable.')

  await c.send({
    content: `${label} #${id}`,

    components: [threadButton(gid, id, process.env.APP_URL)],

    allowedMentions: {
      parse: [],
    },
  })
}

// ==================================================
// COMMAND HANDLER
// ==================================================

export async function handleCommand(i, store, url) {
  if (!i.isChatInputCommand() || !i.inCachedGuild() || !commands.some((c) => c.name === i.commandName)) {
    return
  }

  const gid = i.guildId

  const user = actorFor(
    {
      id: i.user.id,
      name: i.user.username,
      avatar: i.user.displayAvatarURL(),
    },
    i.member,
  )

  try {
    await i.deferReply({
      flags: MessageFlags.Ephemeral,
    })

    check(hasAdmin(i.guild), 'Grant Ticketly Administrator (8) before using commands.')

    // ==============================================
    // SERVER LINKING
    // ==============================================

    if (i.commandName === 'get-key' || i.commandName === 'link-bot') {
      return await handleLink(i, store, user, url)
    }

    check(await store.enabled(gid), 'Ask a manager to run /get-key, then /link-bot.')

    const { options, commandName: command } = i

    // ==============================================
    // PANEL PUBLISHING
    // ==============================================

    if (command === 'rank' || command === 'leaderboard') {
      const plan = await store.plans.read(gid)
      const modules = activeSettings(plan.tier, plan.settings)
      const top = command === 'leaderboard'
      check(top ? modules.leaderboard : modules.leveling, 'This feature is not enabled on this server.')
      const scores = await store.plans.scores(gid, top ? null : user.id)
      const score = (points) => 'Level ' + Math.floor(Number(points) / 100) + ' · ' + points + ' XP'
      const content = top
        ? scores.map((r, j) => j + 1 + '. ' + r.name + ' · ' + score(r.points)).join('\n') ||
          'No XP yet.'
        : score(scores[0]?.points || 0)
      return i.editReply({ content, allowedMentions: { parse: [] } })
    }

    if (command === 'panel') {
      const result = await publishPanel({
        guild: i.guild,
        member: i.member,
        actor: user,
        db: store,
        source: 'Discord',

        input: {
          channel: options.getChannel('channel', true).id,

          support_role: options.getRole('support_role', true).id,

          usage_role: options.getRole('usage_role', true).id,
        },
      })

      return await i.editReply({
        content: 'Published your ticket panel. <' + result.url + '>',

        allowedMentions: {
          parse: [],
        },
      })
    }

    const id = options.getInteger('id')

    // ==============================================
    // LIST TICKETS
    // ==============================================

    if (command === 'tickets') {
      const rows = await store.list(gid, user)

      const output =
        rows
          .slice(0, 10)
          .map((t) => `#${t.id} · ${t.status} · ${t.subject}`)
          .join('\n') || 'No tickets yet.'

      const components = []

      // Discord permits up to five buttons per row.
      // Include direct links to the first ten tickets.

      for (let offset = 0; offset < Math.min(rows.length, 10); offset += 5) {
        const row = new ActionRowBuilder()

        for (const ticket of rows.slice(offset, offset + 5)) {
          row.addComponents(
            new ButtonBuilder()
              .setLabel(`Ticket #${ticket.id}`)
              .setStyle(ButtonStyle.Link)
              .setURL(threadURL(gid, ticket.id, url)),
          )
        }

        components.push(row)
      }

      components.push(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('Access Tickets')
            .setStyle(ButtonStyle.Link)
            .setURL(accessURL(url)),
        ),
      )

      return await i.editReply({
        content: '**Your accessible tickets**\n\n' + output,

        components,

        allowedMentions: {
          parse: [],
        },
      })
    }

    // ==============================================
    // OPEN EXISTING THREAD
    // ==============================================

    if (command === 'thread') {
      // Verify access using the existing database rules.
      await store.messages(gid, user, id)

      return await i.editReply({
        content:
          `**Ticket #${id}**\n\n` + 'Click the button below to open your private ticket chatroom.',

        components: [threadButton(gid, id, url)],

        allowedMentions: {
          parse: [],
        },
      })
    }

    // ==============================================
    // CREATE / REPLY / CLAIM / CLOSE
    // ==============================================

    const result = await store.act(
      gid,
      user,

      command === 'ticket' ? 'open' : command,

      {
        id,
        category: 'General',
        subject: options.getString('subject'),
        text: options.getString('message'),
      },

      'Discord',
    )

    const resolvedId = result.id ?? id

    check(resolvedId, 'Could not resolve the ticket number.', 500)

    let output

    switch (command) {
      case 'ticket':
        output =
          `**Ticket #${resolvedId} created!**\n\n` +
          'Your private support chatroom is ready. ' +
          'Click Open Ticket to speak with the support team.'
        break

      case 'reply':
        output = `**Message sent to ticket #${resolvedId}.**`
        break

      case 'claim':
        output = `**You claimed ticket #${resolvedId}.**\n\n` + 'You can now assist the ticket creator.'
        break

      case 'close':
        output = `**Ticket #${resolvedId} closed.**`
        break

      default:
        output = `Saved ticket #${resolvedId}.`
    }

    return await i.editReply({
      content: output,

      components: [threadButton(gid, resolvedId, url)],

      allowedMentions: {
        parse: [],
      },
    })
  } catch (e) {
    await store.event(gid, user, 'Command failed · ' + i.commandName, 'Discord').catch(() => {})

    const message = e.publicStatus ? e.message : 'Could not complete that action. Please try again.'

    if (i.deferred || i.replied) {
      await i
        .editReply({
          content: message,
          components: [],
        })
        .catch(() => {})
    } else {
      await i
        .reply({
          content: message,
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {})
    }
  }
}

// ==================================================
// START DISCORD BOT
// ==================================================

export function startBot(db, env) {
  const report = () => {
    console.error('Discord event failed. Check the bot configuration.')
  }

  const register = async (g) => {
    try {
      const existing = await g.commands.fetch()

      for (const spec of commands) {
        const prev = existing.find((c) => c.name === spec.name)

        if (!prev) {
          await g.commands.create(spec)
        } else if (!prev.equals(spec, true)) {
          await prev.edit(spec)
        }
      }
    } catch {
      await db.event(g.id, service, 'Command registration failed', 'Bot').catch(report)
    }
  }

  // ================================================
  // CLIENT ERROR
  // ================================================

  client.on('error', report)
  attachAutomation(client, db, report)

  // ================================================
  // BOT READY
  // ================================================

  client.once('clientReady', async () => {
    if (client.user.id !== env.DISCORD_CLIENT_ID) {
      console.error('Discord application ID and bot token mismatch.')

      return client.destroy()
    }

    console.log('Ticketly website:', env.APP_URL)

    for (const g of client.guilds.cache.values()) {
      await register(g)
    }
  })

  // ================================================
  // BOT INSTALLED
  // ================================================

  client.on('guildCreate', (g) => {
    db.event(g.id, service, 'Bot installed', 'Bot').catch(report)

    register(g).catch(report)
  })

  // ================================================
  // BOT REMOVED
  // ================================================

  client.on('guildDelete', (g) => {
    clearGuildLinks(g.id)
    db.plans.invalidate(g.id)

    db.disconnect(g.id).catch(report)
  })

  // ================================================
  // DISCORD INTERACTIONS
  // ================================================

  client.on('interactionCreate', (i) => {
    const run = i.isChatInputCommand() ? handleCommand : handlePanel

    run(i, db, env.APP_URL).catch(report)
  })

  // ================================================
  // LOGIN
  // ================================================

  return client.login(env.DISCORD_BOT_TOKEN)
}
