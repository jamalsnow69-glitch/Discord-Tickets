import {
  PermissionFlagsBits as P,
  ChannelType,
} from 'discord.js'

export function check(
  ok,
  message = 'Access denied.',
  status = 403,
) {
  if (!ok) {
    throw Object.assign(
      Error(message),
      { publicStatus: status },
    )
  }
}

export const hasAdmin = g =>
  Boolean(
    g?.members.me?.permissions.has(P.Administrator),
  )

export const actorFor = (user, member) => ({
  ...user,

  manage: member.permissions.has(P.ManageGuild),

  roles: [
    ...(member.roles?.cache?.keys() || []),
  ],
})

export const hasRole = (actor, id) =>
  Boolean(
    id && actor.roles?.includes(id),
  )

// Support access is based on the ticket's assigned role.
export const supports = (user, ticket) =>
  hasRole(user, ticket.support_role)

export const canReadTicket = (user, ticket) =>
  Boolean(
    ticket &&
    (
      ticket.owner === user.id ||
      supports(user, ticket)
    ),
  )

export const validChannel = c =>
  c?.type === ChannelType.GuildText &&
  c.permissionsFor(
    c.guild.roles.everyone,
  )?.has(P.ViewChannel) === false &&
  c.permissionsFor(
    c.guild.members.me,
  )?.has([
    P.ViewChannel,
    P.SendMessages,
  ])

export function validRole(g, id, usage = false) {
  const role = g.roles.cache.get(id)

  return Boolean(
    role &&
    !role.managed &&
    (usage || id !== g.id),
  )
}

export const textChannel = (channel, member) =>
  channel?.type === ChannelType.GuildText &&
  channel.permissionsFor(member)?.has([
    P.ViewChannel,
    P.SendMessages,
  ])

export function optionsFor(guild, member) {
  const available = guild.channels.cache

  const pack = ({ id, name }) => ({
    id,
    name,
  })

  return {
    channels: available
      .filter(c =>
        validChannel(c) &&
        c.permissionsFor(member)?.has(P.ViewChannel),
      )
      .map(pack),

    targets: available
      .filter(c => textChannel(c, member))
      .map(pack),

    roles: guild.roles.cache
      .filter(r => !r.managed)
      .sort((a, b) => b.position - a.position)
      .map(pack),
  }
}

export function clean(value, limit) {
  check(
    typeof value === 'string' &&
    value.trim() &&
    value.length <= limit,

    'Check the required fields and their length.',
    400,
  )

  return value.trim()
}

export function validateSettings(body, g, member) {
  check(
    body &&
    typeof body === 'object' &&
    !Array.isArray(body),

    'Invalid settings payload.',
    400,
  )

  const {
    channel,
    support_role,
    usage_role,
    intake,
    open_limit,
    color,
  } = body

  if (channel) {
    check(
      optionsFor(g, member).channels.some(
        c => c.id === channel,
      ),

      'Choose a private log channel.',
      400,
    )
  }

  if (support_role) {
    check(
      validRole(g, support_role),
      'Choose a support role in this server.',
      400,
    )
  }

  if (usage_role) {
    check(
      validRole(g, usage_role, true),
      'Choose a usage role in this server.',
      400,
    )
  }

  check(
    typeof intake === 'boolean',
    'Invalid ticket intake setting.',
    400,
  )

  check(
    Number.isInteger(open_limit) &&
    open_limit >= 0 &&
    open_limit <= 25,

    'The open ticket limit must be between 0 and 25.',
    400,
  )

  check(
    typeof color === 'string' &&
    /^#[0-9a-f]{6}$/i.test(color),

    'Choose a valid panel color.',
    400,
  )

  return {
    channel: channel || null,

    support_role: support_role || null,

    usage_role: usage_role || null,

    intake,
    open_limit,
    color,

    title: clean(body.title, 100),

    description: clean(body.description, 1500),

    button: clean(body.button, 60),
  }
}