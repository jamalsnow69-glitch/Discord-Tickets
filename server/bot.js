import { linkCommands, handleLink, clearGuildLinks } from './linking.js'
import { Client, GatewayIntentBits, MessageFlags } from 'discord.js'
import { check, validChannel, hasAdmin, actorFor } from './access.js'
import { panelCommand, publishPanel, handlePanel } from './panels.js'
export { validChannel } from './access.js'

export const client = new Client({ intents: [GatewayIntentBits.Guilds] })
const service = { name: 'Ticketly' }
const ticketId = { type: 4, name: 'id', description: 'Ticket number', min_value: 1, required: true }
const body = {
  type: 3,
  name: 'message',
  description: 'Private ticket message',
  max_length: 1800,
  required: true,
}
export const commands = [
  ...linkCommands,
  panelCommand,
  {
    name: 'ticket',
    description: 'Open a private support ticket',
    options: [
      { type: 3, name: 'subject', description: 'Issue summary', max_length: 100, required: true },
      body,
    ],
  },
  { name: 'tickets', description: 'See recent tickets you can access' },
  { name: 'thread', description: 'Read the latest ticket replies', options: [ticketId] },
  { name: 'reply', description: 'Reply to a ticket', options: [ticketId, body] },
  {
    name: 'claim',
    description: 'Assign a ticket to yourself',
    options: [ticketId],
    // Per-ticket access is enforced in store.act, including the support role.
    default_member_permissions: null,
  },
  { name: 'close', description: 'Close your ticket', options: [ticketId] },
]

export const guildFor = (id) => (client.isReady() ? client.guilds.cache.get(id) : null)
export async function notify(gid, channel, label, id) {
  const c = guildFor(gid)?.channels.cache.get(channel)
  check(validChannel(c))
  await c.send({
    content: label + ' #' + id + ' · ' + process.env.APP_URL + '/?server=' + gid + '&ticket=' + id,
    allowedMentions: { parse: [] },
  })
}
export async function handleCommand(i, store, url) {
  if (!i.isChatInputCommand() || !i.inCachedGuild() || !commands.some((c) => c.name === i.commandName))
    return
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
    await i.deferReply({ flags: MessageFlags.Ephemeral })
    check(hasAdmin(i.guild), 'Grant Ticketly Administrator (8) before using commands.')
    if (i.commandName === 'get-key' || i.commandName === 'link-bot')
      return await handleLink(i, store, user, url)
    check(await store.enabled(gid), 'Ask a manager to run /get-key, then /link-bot.')
    const { options, commandName: command } = i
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
        allowedMentions: { parse: [] },
      })
    }
    const id = options.getInteger('id')
    let output
    if (command === 'tickets') {
      const rows = await store.list(gid, user)
      output =
        rows
          .slice(0, 10)
          .map((t) => '#' + t.id + ' · ' + t.status + ' · ' + t.subject)
          .join('\n') || 'No tickets yet.'
    } else if (command === 'thread') {
      const rows = await store.messages(gid, user, id)
      output = rows
        .map((m) => m.name + ': ' + m.text)
        .join('\n')
        .slice(-1700)
    } else {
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
      output = 'Saved ticket #' + result.id
    }
    await i.editReply({
      content: output + '\n<' + url + '/?server=' + gid + '>',
      allowedMentions: { parse: [] },
    })
  } catch (e) {
    await store.event(gid, user, 'Command failed · ' + i.commandName, 'Discord').catch(() => {})
    if (i.deferred)
      await i
        .editReply(e.publicStatus ? e.message : 'Could not complete that action. Please try again.')
        .catch(() => {})
  }
}
export function startBot(db, env) {
  const report = () => console.error('Discord event failed. Check the bot configuration.')
  const register = async (g) => {
    try {
      // Upsert only this project's commands, preserving other commands on the app.
      const existing = await g.commands.fetch()
      for (const spec of commands) {
        const prev = existing.find((c) => c.name === spec.name)
        if (!prev) await g.commands.create(spec)
        else if (!prev.equals(spec, true)) await prev.edit(spec)
      }
    } catch {
      await db.event(g.id, service, 'Command registration failed', 'Bot').catch(report)
    }
  }
  client.on('error', report)
  client.once('clientReady', async () => {
    if (client.user.id !== env.DISCORD_CLIENT_ID) {
      console.error('Discord application ID and bot token mismatch.')
      return client.destroy()
    }
    console.log('Discord bot online')
    for (const g of client.guilds.cache.values()) await register(g)
  })
  client.on('guildCreate', (g) => {
    db.event(g.id, service, 'Bot installed', 'Bot').catch(report)
    register(g).catch(report)
  })
  client.on('guildDelete', (g) => {
    clearGuildLinks(g.id)
    db.disconnect(g.id).catch(report)
  })
  client.on('interactionCreate', (i) => {
    const run = i.isChatInputCommand() ? handleCommand : handlePanel
    run(i, db, env.APP_URL).catch(report)
  })
  return client.login(env.DISCORD_BOT_TOKEN)
}
