import { randomUUID } from 'node:crypto'
import {
  SlashCommandBuilder,
  PermissionFlagsBits as P,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  LabelBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} from 'discord.js'
import { actorFor, check, hasAdmin, hasRole, textChannel, validRole } from './access.js'

export const panelCommand = new SlashCommandBuilder()
  .setName('panel')
  .setDescription('Post a role-restricted ticket panel')
  .setDefaultMemberPermissions(P.ManageGuild)
  .addChannelOption((o) =>
    o
      .setName('channel')
      .setDescription('Where the panel will appear')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true),
  )
  .addRoleOption((o) =>
    o
      .setName('support_role')
      .setDescription('Can read, claim, and answer this panel’s tickets')
      .setRequired(true),
  )
  .addRoleOption((o) =>
    o.setName('usage_role').setDescription('Can open tickets using this panel').setRequired(true),
  )
  .toJSON()

export const panelURL = (p) =>
  'https://discord.com/channels/' + p.guild + '/' + p.channel + '/' + p.message
const roleError = 'One of the selected roles no longer exists or is managed by an integration.'
const adminError = 'Grant the Ticketly bot Administrator in this server first.'
function validateRoles(g, p) {
  check(validRole(g, p.support_role) && validRole(g, p.usage_role, true), roleError, 400)
}
function components(p, disabled = false) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('ticket:open:' + p.id)
        .setStyle(ButtonStyle.Primary)
        .setLabel(disabled ? 'Panel disabled' : p.button)
        .setDisabled(disabled),
    ),
  ]
}

export async function publishPanel({ guild, member, actor, db, input, source }) {
  check(
    actor.manage && member.permissions.has(P.ManageGuild),
    'You need Manage Server to publish a panel.',
  )
  check(hasAdmin(guild), adminError)
  const config = await db.enabled(guild.id)
  check(config, 'Run /get-key and /link-bot first.', 409)
  const channel = guild.channels.cache.get(input.channel)
  check(textChannel(channel, member), 'Choose a text channel where you can view and send messages.')
  validateRoles(guild, input)
  const { title, description, button, color } = config
  const p = {
    id: randomUUID(),
    guild: guild.id,
    channel: channel.id,
    support_role: input.support_role,
    usage_role: input.usage_role,
    title,
    description,
    button,
    color,
  }
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(color)
    .setFooter({ text: 'Ticketly • Private support' })
  const message = await channel.send({
    embeds: [embed],
    components: components(p),
    allowedMentions: { parse: [] },
  })
  p.message = message.id
  try {
    await db.savePanel(p, actor, source)
  } catch (e) {
    // An unsaved message must never become a working entry point.
    await message.edit({ components: components(p, true) }).catch(() => {})
    throw e
  }
  return { id: p.id, url: panelURL(p) }
}

export async function disablePanel(guild, actor, id, db) {
  check(
    typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id),
    'Invalid panel ID.',
    400,
  )
  const p = await db.disable(guild.id, actor, id)
  try {
    const ch = guild.channels.cache.get(p.channel)
    await ch.messages.edit(p.message, { components: components(p, true) })
    return { disabled: true, updated: true }
  } catch {
    // The database block also applies if the message has already been deleted.
    return { disabled: true, updated: false }
  }
}

function field(id, label, style, max) {
  return new LabelBuilder()
    .setLabel(label)
    .setTextInputComponent(
      new TextInputBuilder().setCustomId(id).setStyle(style).setRequired(true).setMaxLength(max),
    )
}
function modal(id) {
  return new ModalBuilder()
    .setTitle('Create a ticket')
    .setCustomId('ticket:submit:' + id)
    .addLabelComponents(
      field('subject', 'Subject', TextInputStyle.Short, 100),
      field('text', 'How can we help?', TextInputStyle.Paragraph, 1800),
    )
}

export async function handlePanel(i, db, origin) {
  if (!i.inCachedGuild() || (!i.isButton() && !i.isModalSubmit())) return
  const match = /^ticket:(open|submit):([0-9a-f-]{36})$/i.exec(i.customId)
  if (!match || i.isButton() !== (match[1] === 'open')) return
  const gid = i.guildId
  const user = actorFor(
    { id: i.user.id, name: i.user.username, avatar: i.user.displayAvatarURL() },
    i.member,
  )
  try {
    if (!i.isButton()) await i.deferReply({ flags: MessageFlags.Ephemeral })
    check(hasAdmin(i.guild), adminError)
    const [p, server] = await Promise.all([db.panel(gid, match[2]), db.enabled(gid)])
    check(
      server && p && p.channel === i.channelId && p.message === i.message?.id,
      'This ticket panel is unavailable.',
    )
    check(server.intake, 'New tickets are currently paused.')
    validateRoles(i.guild, p)
    check(hasRole(user, p.usage_role), 'You need the usage role selected for this panel.')
    if (i.isButton()) return await i.showModal(modal(p.id))
    const result = await db.act(
      gid,
      user,
      'open',
      {
        category: 'General',
        subject: i.fields.getTextInputValue('subject'),
        text: i.fields.getTextInputValue('text'),
      },
      'Discord',
      { id: p.id, channel: i.channelId, message: p.message, interaction: i.id },
    )
    await i.editReply({
      content:
        'Ticket #' +
        result.id +
        ' created. Use /thread or /reply, or open it on the website.\n<' +
        origin +
        '/?server=' +
        gid +
        '&ticket=' +
        result.id +
        '>',
      allowedMentions: { parse: [] },
    })
  } catch (e) {
    const content = e.publicStatus
      ? e.message
      : 'Unable to open this ticket. Please contact a server manager.'
    if (!i.replied)
      await (
        i.deferred ? i.editReply(content) : i.reply({ content, flags: MessageFlags.Ephemeral })
      ).catch(() => {})
    await db
      .event(gid, user, 'Panel request rejected · ' + (e.publicStatus || 500), 'Discord')
      .catch(() => {})
  }
}
