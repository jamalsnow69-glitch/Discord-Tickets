import { AuditLogEvent as Audit, Events, PermissionFlagsBits as P } from 'discord.js'
import { createHash } from 'node:crypto'
import { activeSettings, features } from '../shared/features.js'
import { hasAdmin } from './access.js'

const dangerous = [
  P.Administrator,
  P.ManageGuild,
  P.ManageRoles,
  P.ManageChannels,
  P.BanMembers,
  P.KickMembers,
  P.ManageWebhooks,
]
const destructive = new Set([
  Audit.ChannelDelete,
  Audit.RoleDelete,
  Audit.MemberBanAdd,
  Audit.MemberKick,
  Audit.WebhookCreate,
])
const noMentions = { parse: [], repliedUser: false }
const asText = (template, member, level) =>
  template.replace(
    /\{(server|name|level)\}/g,
    (_, token) =>
      ({
        name: member.user.username,
        server: member.guild.name,
        level,
      })[token] ?? '',
  )

const domainMatch = (host, list) => list.some((d) => host === d || host.endsWith('.' + d))
const official = [
  'discord.com',
  'discord.gg',
  'discordapp.com',
  'discordapp.net',
  'discord.gift',
  'discordstatus.com',
  'discord.dev',
]

export function suspiciousLink(text, { blocked = [], allowed = [] }) {
  const links =
    text
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .match(/(?:https?:\/\/|www\.)[^\s<>()]+|(?:[\w-]+\.)+[a-z]{2,}(?=[/:?\s)>]|$)/gi) || []
  for (const raw of links) {
    try {
      const url = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw)
      const host = url.hostname.replace(/\.+$/, '')
      if (domainMatch(host, blocked)) return true
      if (domainMatch(host, [...official, ...allowed])) continue
      const skeleton = host.replace(/[1l]/g, 'i').replace(/0/g, 'o').replace(/[-.]/g, '')
      if (url.username || url.password || /d[iy]sco(r|rr)d|dicsord|disocrd/.test(skeleton)) return true
      if (/nitro|steamcommunity|discord/i.test(text) && host.includes('xn--')) return true
    } catch {
      // Ignore fragments that aren't URLs.
    }
  }
  for (const match of text.matchAll(/\[((?:https?:\/\/)?[\w.-]+\.[a-z]+)\]\((https?:\/\/[^\s)]+)\)/gi)) {
    try {
      const label = new URL(match[1].includes('://') ? match[1] : 'https://' + match[1])
      const actual = new URL(match[2])
      if (label.hostname !== actual.hostname && !domainMatch(actual.hostname, allowed)) return true
    } catch {}
  }
  return false
}

// Bounded, short-lived counters. Never retain chat text or fetch user links.
function counters() {
  const windows = new Map()
  return (key, seconds, limit) => {
    const now = Date.now()
    const hits = (windows.get(key) || []).filter((t) => t > now - seconds * 1000)
    hits.push(now)
    windows.delete(key)
    if (windows.size >= 30000) windows.delete(windows.keys().next().value)
    windows.set(key, hits.slice(-limit))
    return hits.length >= limit
  }
}

export function createAutomation(db, self) {
  const count = counters()
  const log = (guild, name, id, action) => db.event(guild.id, { name, id }, action, 'Bot')

  async function modules(guild) {
    if (!guild || !hasAdmin(guild)) return {}
    const { tier, settings } = await db.plans.runtime(guild.id)
    return activeSettings(tier, settings)
  }

  async function audit(entry, guild) {
    if (!entry || !guild || (!destructive.has(entry.action) && entry.action !== Audit.BotAdd)) return
    if (Math.abs(Date.now() - entry.createdTimestamp) > 120000 || entry.executorId === self()) return
    const { antiNuke, antiBot } = await modules(guild)
    // A replayed audit entry is still only one action.
    if (entry.id && count('entry:' + guild.id + ':' + entry.id, 120, 2)) return
    if (entry.action === Audit.BotAdd) {
      if (
        !antiBot ||
        !entry.targetId ||
        entry.targetId === self() ||
        antiBot.trusted.includes(entry.targetId)
      )
        return
      let outcome = 'unapproved addition'
      if (antiBot.action === 'Kick unapproved bots') {
        const bot = await guild.members.fetch({ user: entry.targetId, force: true }).catch(() => null)
        if (bot?.user.bot && bot.kickable && bot.id !== self()) {
          outcome = await bot.kick('Ticketly anti-bot policy').then(
            () => 'removed',
            () => 'removal failed',
          )
        } else outcome = 'could not remove'
      }
      await log(guild, 'Anti-bot', entry.executorId, 'Bot ' + entry.targetId + ' · ' + outcome)
      return
    }

    const actor = entry.executorId
    if (!antiNuke || !actor || actor === guild.ownerId || antiNuke.trusted.includes(actor)) return
    const key = 'audit:' + guild.id + ':' + actor
    if (!count(key, antiNuke.seconds, antiNuke.limit) || count(key + ':cooldown', antiNuke.seconds, 2))
      return
    let outcome = 'logged'
    if (antiNuke.action === 'Remove dangerous roles') {
      const member = await guild.members.fetch({ user: actor, force: true }).catch(() => null)
      const roles = member?.manageable
        ? [...member.roles.cache.values()].filter(
            (role) =>
              role.id !== guild.id && !role.managed && role.editable && role.permissions.any(dangerous),
          )
        : []
      let removed = 0
      for (const role of roles) {
        try {
          await member.roles.remove(role.id, 'Ticketly anti-nuke threshold exceeded')
          removed++
        } catch {}
      }
      outcome = removed ? 'removed ' + removed + ' administrative role(s)' : 'no roles removed'
    }
    await log(guild, 'Anti-nuke', actor, 'Rapid administrative actions by ' + actor + ' · ' + outcome)
  }

  async function publish(guild, rule, member, level) {
    const channel = guild.channels.cache.get(rule.channel)
    if (!channel?.isTextBased() || channel.guildId !== guild.id) return
    await channel.send({ content: asText(rule.message, member, level), allowedMentions: noMentions })
  }

  async function membership(member, key) {
    if (member.user?.bot || !member.user) return
    const config = (await modules(member.guild))[key]
    if (config) await publish(member.guild, config, member)
  }

  async function message(msg, edited = false) {
    const { guild, author, member } = msg
    if (!guild || !author || author.bot || msg.webhookId || msg.system) return
    const cfg = await modules(guild)
    if (!Object.keys(cfg).length) return
    const key = guild.id + ':' + author.id
    const text = (msg.content || '').trim()
    const lower = text.toLowerCase()
    const matches = []
    if (cfg.phishing && suspiciousLink(text, cfg.phishing)) matches.push('phishing')
    if (!edited && cfg.flood && count('flood:' + key, 10, cfg.flood.limit + 1)) matches.push('flood')
    if (!edited && cfg.repeats && text) {
      const stamp = createHash('sha256').update(lower).digest('hex')
      if (count('repeat:' + key + ':' + stamp, 30, cfg.repeats.limit + 1)) matches.push('repeats')
    }
    if (
      cfg.mentions &&
      (msg.mentions.users.size + msg.mentions.roles.size > cfg.mentions.limit || msg.mentions.everyone)
    )
      matches.push('mentions')
    if (
      cfg.invites &&
      !cfg.invites.allowed.includes(msg.channelId) &&
      /(?:discord(?:app)?\.com\/invite|discord\.gg)\/[\w-]+/i.test(text)
    )
      matches.push('invites')
    if (cfg.words && cfg.words.items.some((item) => lower.includes(item.toLowerCase())))
      matches.push('words')
    if (
      cfg.files &&
      [...msg.attachments.values()].some((file) =>
        cfg.files.items.some((ext) => file.name?.toLowerCase().endsWith('.' + ext.toLowerCase())),
      )
    )
      matches.push('files')
    if (cfg.caps) {
      const letters = text.match(/\p{L}/gu)?.length || 0
      const capitals = text.match(/\p{Lu}/gu)?.length || 0
      if (letters >= 15 && 100 * capitals >= letters * cfg.caps.percent) matches.push('caps')
    }

    if (matches.length) {
      let outcome = 'logged'
      if (matches.some((k) => cfg[k].action === 'Delete message')) {
        outcome = msg.deletable
          ? await msg.delete().then(
              () => 'deleted',
              () => 'delete failed',
            )
          : 'could not delete'
      }
      if (!count('notice:' + key, 5, 2)) {
        await log(
          guild,
          author.username,
          author.id,
          matches.map((k) => features[k].label).join(', ') + ' in #' + msg.channelId + ' · ' + outcome,
        )
      }
      return
    }
    if (edited) return
    if (
      cfg.responder &&
      lower === cfg.responder.trigger.toLowerCase() &&
      !count('answer:' + msg.channelId, 30, 2)
    ) {
      await msg.channel.send({ content: cfg.responder.message, allowedMentions: noMentions })
    }
    if (cfg.leveling && !cfg.leveling.ignore.includes(msg.channelId)) {
      const points = await db.plans.award(guild.id, author, cfg.leveling)
      if (
        points &&
        member &&
        cfg.announcements &&
        Math.floor(points / 100) > Math.floor((points - cfg.leveling.points) / 100)
      ) {
        await publish(guild, cfg.announcements, member, Math.floor(points / 100))
      }
    }
  }
  return { audit, message, membership }
}

export function attachAutomation(client, db, report) {
  const handlers = createAutomation(db, () => client.user?.id)
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) =>
    handlers.audit(entry, guild).catch(report),
  )
  client.on(Events.MessageCreate, (msg) => handlers.message(msg).catch(report))
  client.on(Events.MessageUpdate, (_, msg) => handlers.message(msg, true).catch(report))
  client.on(Events.GuildMemberAdd, (m) => handlers.membership(m, 'welcomes').catch(report))
  client.on(Events.GuildMemberRemove, (m) => handlers.membership(m, 'farewells').catch(report))
}
