import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { PermissionFlagsBits as P } from 'discord.js'
import { check, hasAdmin } from './access.js'

const manager = String(P.ManageGuild)
export const linkCommands = [
  {
    name: 'get-key',
    description: 'Show an eight-digit code on the Ticketly website',
    default_member_permissions: manager,
  },
  {
    name: 'link-bot',
    description: 'Connect this server using your Ticketly code',
    default_member_permissions: manager,
    options: [
      {
        name: 'key',
        description: 'Eight digits from Ticketly',
        type: 3,
        required: true,
        min_length: 8,
        max_length: 8,
      },
    ],
  },
]

// The bot and API share one Node process. Only verified connections go into PostgreSQL.
const links = new Map()
function current(uid) {
  const link = links.get(uid)
  if (link && link.expires <= Date.now()) links.delete(uid)
  return links.get(uid)
}
setInterval(() => {
  for (const uid of links.keys()) current(uid)
}, 15000).unref()

export function clearGuildLinks(gid) {
  for (const [uid, entry] of links) if (entry.guild === gid) links.delete(uid)
}

// Only the authenticated command issuer can see their own code. Never use a caller-supplied ID.
export function linkStatus(req, res) {
  res.set('Cache-Control', 'private, no-store')
  const { user, guilds } = req.session
  check(user, 'Sign in first.', 401)
  const link = current(user.id)
  if (!link || link.saving) return res.json({ user: user.id })
  const { guild, name, expires, id, key } = link
  if (!key) {
    // A member may have joined or become a manager since their last sign-in.
    const known = guilds.find((g) => g.id === guild)
    if (!known) guilds.push({ id: guild, name, manage: true, icon: null })
    else if (!known.manage) known.manage = true
  }
  res.json({ user: user.id, id, guild, name, key, linked: !key, remaining: expires - Date.now() })
}

export async function handleLink(i, db, user, origin) {
  const uid = i.user.id,
    gid = i.guildId
  check(
    user.id === uid && user.manage && i.member.permissions.has(P.ManageGuild),
    'You need Manage Server.',
  )
  check(hasAdmin(i.guild), 'The bot needs Administrator (8).')
  check(!(await db.enabled(gid)), 'Already linked. Open Connected Servers on Ticketly.')
  const old = current(uid)
  check(!old?.saving, 'Your connection is being saved.')
  if (i.commandName === 'get-key') {
    const now = Date.now()
    check(
      !old?.key || now - old.issued >= 15000,
      'Check your website. Wait 15 seconds before requesting another code.',
    )
    let key
    do {
      key = String(randomInt(100000000)).padStart(8, '0')
    } while (key === old?.key)
    links.set(uid, {
      id: randomUUID(),
      guild: gid,
      name: i.guild.name,
      key,
      issued: now,
      expires: now + 300000,
      tries: 5,
    })
    await db.event(gid, user, 'Requested link code', 'Discord').catch(() => {})
    return i.editReply(
      'Open <' +
        origin +
        '/> with this Discord account. Use /link-bot here with the code shown there within 5 minutes. Keep it private.',
    )
  }
  check(
    i.commandName === 'link-bot' && old?.key && old.guild === gid,
    'Run /get-key in this server first.',
  )
  const value = i.options.getString('key', true)
  if (!/^\d{8}$/.test(value) || !timingSafeEqual(Buffer.from(value), Buffer.from(old.key))) {
    if (--old.tries === 0) links.delete(uid)
    await db.event(gid, user, 'Rejected link code', 'Discord').catch(() => {})
    return i.editReply(
      old.tries ? 'Invalid code. Attempts left: ' + old.tries : 'Too many attempts. Run /get-key again.',
    )
  }
  // Reserve the code before awaiting the write, so concurrent submissions cannot reuse it.
  old.saving = true
  delete old.key
  try {
    await db.act(gid, user, 'connect', {}, 'Discord')
  } catch (e) {
    if (links.get(uid) === old) links.delete(uid)
    throw e
  }
  if (links.get(uid) === old) {
    clearGuildLinks(gid)
    links.set(uid, { id: old.id, guild: gid, name: i.guild.name, expires: Date.now() + 60000 })
  }
  return i.editReply(
    'Server linked. Select it in Connected Servers to open settings. <' +
      origin +
      '/?page=connected#connected>',
  )
}
