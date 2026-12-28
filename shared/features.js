// One catalogue drives the dashboard and server validation. All modules start off.
const num = (label, value, min, max) => ({ type: 'number', label, value, min, max })
const text = (label, value = '', max = 500) => ({ type: 'text', label, value, max })
const lines = (label, max = 30) => ({ type: 'lines', label, value: [], max })
const ids = (label) => ({ type: 'ids', label, value: [], max: 25 })
const channel = { type: 'channel', label: 'Post in', value: '' }
const response = (...options) => ({ type: 'select', label: 'Action', options, value: options[0] })
const moderate = response('Log only', 'Delete message')
const level = 'leveling'
const feature = (plan, group, label, description, fields = {}, intent, requires) => ({
  plan,
  group,
  label,
  description,
  fields,
  intent,
  requires,
})
const plus = (...args) => feature('Plus', ...args)
const tickets = (...args) => feature('Premium', 'Ticket tools', ...args)
const guard = (name, help, settings = {}, intent = 'content') =>
  feature('Premium', 'Message rules', name, help, { ...settings, action: moderate }, intent)
const community = (...args) => feature('Premium', 'Community', ...args)

export const categories = ['General', 'Technical', 'Roles', 'Verification', 'Moderation', 'Other']
export const features = {
  antiNuke: plus(
    'Protection',
    'Anti-nuke',
    'Watch rapid channel and role deletions, bans, kicks and webhook creation by one account. Removing roles affects only editable administrative roles below Ticketly.',
    {
      limit: num('Actions before intervention', 4, 2, 25),
      seconds: num('Window in seconds', 20, 5, 120),
      trusted: ids('Exempt account IDs'),
      action: response('Log only', 'Remove dangerous roles'),
    },
  ),
  phishing: plus(
    'Protection',
    'Anti-phishing',
    'Check links against your domain rules and flag suspicious Discord lookalikes and disguised links.',
    {
      blocked: { ...lines('Blocked domains'), type: 'domains' },
      allowed: { ...lines('Trusted domains'), type: 'domains' },
      action: moderate,
    },
    'content',
  ),
  antiBot: plus(
    'Protection',
    'Anti-bot',
    'Check newly added bots against your allowlist. Ticketly never removes itself.',
    {
      trusted: ids('Allowed bot IDs'),
      action: response('Log only', 'Kick unapproved bots'),
    },
  ),
  leveling: plus(
    'Leveling',
    'Message XP',
    'Members earn XP for eligible messages. Each 100 XP earns a level. Members can use /rank.',
    {
      points: num('XP per message', 10, 1, 100),
      seconds: num('Cooldown in seconds', 60, 10, 3600),
      ignore: ids('Excluded channel IDs'),
    },
  ),

  welcomeTicket: tickets('Automatic receipt', 'Post a confirmation in each new conversation.', {
    message: text(
      'Confirmation',
      'We received your ticket. A member of the support team will reply here.',
    ),
  }),
  cooldown: tickets('Ticket cooldown', 'Limit how frequently each member can open a new ticket.', {
    minutes: num('Minutes between requests', 5, 1, 1440),
  }),
  categories: tickets('Custom categories', 'Add options to the website ticket form.', {
    items: lines('Category names', 12),
  }),
  templates: tickets('Saved replies', 'Let staff insert a draft response in the ticket dialog.', {
    items: lines('Replies', 20),
  }),
  priority: tickets(
    'Priority queue',
    'Staff can mark requests as urgent and move them to the top of the Tickets tab.',
  ),
  notes: tickets(
    'Private staff notes',
    'Keep notes separate from the conversation and exported transcripts.',
  ),
  reopen: tickets(
    'Reopen tickets',
    'Staff can return a closed ticket to the queue, subject to intake and member limits.',
  ),
  transcript: tickets('Transcript downloads', 'Staff can save a plain text copy of a conversation.'),

  flood: guard(
    'Message flood',
    'Limit messages from one account in ten seconds.',
    { limit: num('Maximum messages', 6, 2, 30) },
    null,
  ),
  repeats: guard('Repeated messages', 'Catch copies of the same message within 30 seconds.', {
    limit: num('Maximum copies', 2, 1, 10),
  }),
  mentions: guard(
    'Mention limits',
    'Limit direct user and role mentions in a message.',
    { limit: num('Maximum mentions', 5, 1, 50) },
    null,
  ),
  invites: guard('Discord invite filter', 'Restrict invite links outside approved channels.', {
    allowed: ids('Allowed channel IDs'),
  }),
  words: guard('Blocked phrases', 'Match words or phrases without regard to case.', {
    items: lines('Phrases'),
  }),
  files: guard('Attachment rules', 'Match uploaded files by extension.', {
    items: { ...lines('File extensions'), value: ['exe', 'scr', 'bat'] },
  }),
  caps: guard(
    'Excessive capitals',
    'Check the uppercase share in messages containing at least 15 letters.',
    { percent: num('Percent uppercase', 85, 50, 100) },
  ),

  welcomes: community(
    'Welcome messages',
    'Greet a new member. Use {name} or {server}.',
    { channel, message: text('Message', 'Welcome to {server}, {name}!') },
    'members',
  ),
  farewells: community(
    'Farewell messages',
    'Post a message when a member leaves. Use {name} or {server}.',
    { channel, message: text('Message', '{name} left {server}.') },
    'members',
  ),
  responder: community(
    'Automatic answers',
    'Answer an exact phrase in chat, at most once per channel every 30 seconds.',
    {
      trigger: text('Trigger', 'How do I get help?', 120),
      message: text('Response', 'Open a private support request with /ticket.'),
    },
    'content',
  ),
  leaderboard: community(
    'XP leaderboard',
    'Give members /leaderboard to view the ten highest scores.',
    {},
    null,
    level,
  ),
  announcements: community(
    'Level announcements',
    'Celebrate a new level. Use {name}, {level} or {server}.',
    { channel, message: text('Message', '{name} reached level {level}!') },
    null,
    level,
  ),
}

export const tiers = ['Free', 'Plus', 'Premium']
export const includes = (tier, key) =>
  Object.hasOwn(features, key) && tiers.indexOf(tier) >= tiers.indexOf(features[key].plan)

export function activeSettings(tier, settings = {}) {
  return Object.fromEntries(
    Object.entries(settings).filter(([key, value]) => {
      if (!value?.enabled || !includes(tier, key)) return false
      const dependency = features[key].requires
      return !dependency || settings[dependency]?.enabled
    }),
  )
}
