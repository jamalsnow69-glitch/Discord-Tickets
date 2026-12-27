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

import {
  actorFor,
  check,
  hasAdmin,
  hasRole,
  textChannel,
  validRole,
} from './access.js'

// ==================================================
// PANEL COMMAND
// ==================================================

export const panelCommand = new SlashCommandBuilder()
  .setName('panel')
  .setDescription('Post a role-restricted ticket panel')
  .setDefaultMemberPermissions(P.ManageGuild)

  .addChannelOption(o =>
    o
      .setName('channel')
      .setDescription('Where the panel will appear')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true),
  )

  .addRoleOption(o =>
    o
      .setName('support_role')
      .setDescription('Can read, claim, reply to and close tickets')
      .setRequired(true),
  )

  .addRoleOption(o =>
    o
      .setName('usage_role')
      .setDescription('Can open tickets using this panel')
      .setRequired(true),
  )

  .toJSON()

// ==================================================
// URL HELPERS
// ==================================================

export const panelURL = p =>
  `https://discord.com/channels/${p.guild}/${p.channel}/${p.message}`

export function ticketURL(gid, id, origin) {
  return new URL(
    `/server/${gid}/thread/${id}`,
    origin,
  ).href
}

// ==================================================
// VALIDATION
// ==================================================

const roleError =
  'One of the selected roles no longer exists or is managed by an integration.'

const adminError =
  'Grant the Ticketly bot Administrator in this server first.'

function validateRoles(g, p) {
  check(
    validRole(g, p.support_role) &&
    validRole(g, p.usage_role, true),

    roleError,
    400,
  )
}

// ==================================================
// DISCORD BUTTONS
// ==================================================

function components(p, disabled = false) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('ticket:open:' + p.id)
        .setStyle(ButtonStyle.Primary)
        .setLabel(
          disabled ? 'Panel disabled' : p.button,
        )
        .setDisabled(disabled),
    ),
  ]
}

function threadComponents(gid, id, origin) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Open Ticket')
        .setStyle(ButtonStyle.Link)
        .setURL(ticketURL(gid, id, origin)),
    ),
  ]
}

// ==================================================
// PUBLISH PANEL
// ==================================================

export async function publishPanel({
  guild,
  member,
  actor,
  db,
  input,
  source,
}) {
  check(
    actor.manage &&
    member.permissions.has(P.ManageGuild),

    'You need Manage Server to publish a panel.',
  )

  check(hasAdmin(guild), adminError)

  const config = await db.enabled(guild.id)

  check(
    config,
    'Run /get-key and /link-bot first.',
    409,
  )

  const channel = guild.channels.cache.get(
    input.channel,
  )

  check(
    textChannel(channel, member),
    'Choose a text channel where you can view and send messages.',
  )

  validateRoles(guild, input)

  const {
    title,
    description,
    button,
    color,
  } = config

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
    .setFooter({
      text: 'Ticketly • Private support',
    })

  const message = await channel.send({
    embeds: [embed],

    components: components(p),

    allowedMentions: {
      parse: [],
    },
  })

  p.message = message.id

  try {
    await db.savePanel(
      p,
      actor,
      source,
    )
  } catch (e) {
    // Prevent unsaved panels from accepting tickets.
    await message.edit({
      components: components(p, true),
    }).catch(() => {})

    throw e
  }

  return {
    id: p.id,
    url: panelURL(p),
  }
}

// ==================================================
// DISABLE PANEL
// ==================================================

export async function disablePanel(
  guild,
  actor,
  id,
  db,
) {
  check(actor.manage)

  check(
    typeof id === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id),

    'Invalid panel ID.',
    400,
  )

  const p = await db.disable(
    guild.id,
    actor,
    id,
  )

  try {
    const channel = guild.channels.cache.get(
      p.channel,
    )

    await channel.messages.edit(
      p.message,
      {
        components: components(p, true),
      },
    )

    return {
      disabled: true,
      updated: true,
    }
  } catch {
    // Database restrictions still apply even if
    // the original Discord message was deleted.

    return {
      disabled: true,
      updated: false,
    }
  }
}

// ==================================================
// TICKET CREATION MODAL
// ==================================================

function field(id, label, style, max) {
  return new LabelBuilder()
    .setLabel(label)
    .setTextInputComponent(
      new TextInputBuilder()
        .setCustomId(id)
        .setStyle(style)
        .setRequired(true)
        .setMaxLength(max),
    )
}

function modal(id) {
  return new ModalBuilder()
    .setTitle('Create a ticket')
    .setCustomId('ticket:submit:' + id)

    .addLabelComponents(
      field(
        'subject',
        'Subject',
        TextInputStyle.Short,
        100,
      ),

      field(
        'text',
        'How can we help?',
        TextInputStyle.Paragraph,
        1800,
      ),
    )
}

// ==================================================
// PANEL INTERACTION HANDLER
// ==================================================

export async function handlePanel(i, db, origin) {
  if (
    !i.inCachedGuild() ||
    (!i.isButton() && !i.isModalSubmit())
  ) {
    return
  }

  const match =
    /^ticket:(open|submit):([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
      .exec(i.customId)

  if (
    !match ||
    i.isButton() !== (match[1] === 'open')
  ) {
    return
  }

  const gid = i.guildId

  let user = {
    id: i.user.id,
    name: i.user.username,
    avatar: i.user.displayAvatarURL(),
  }

  try {
    if (i.isModalSubmit()) {
      await i.deferReply({
        flags: MessageFlags.Ephemeral,
      })
    }

    check(
      hasAdmin(i.guild),
      adminError,
    )

    // ==============================================
    // VERIFY PANEL AND SERVER
    // ==============================================

    const [p, server] = await Promise.all([
      db.panel(gid, match[2]),
      db.enabled(gid),
    ])

    check(
      server &&
      p &&
      p.channel === i.channelId &&
      p.message === i.message?.id,

      'This ticket panel is unavailable.',
    )

    check(
      server.intake,
      'New tickets are currently paused.',
      409,
    )

    validateRoles(i.guild, p)

    // Recheck live membership when submitting a ticket.
    const member = i.isModalSubmit()
      ? await i.guild.members.fetch({
          user: i.user.id,
          force: true,
        })
      : i.member

    user = actorFor(user, member)

    check(
      hasRole(user, p.usage_role),
      'You need the usage role selected for this panel.',
    )

    // ==============================================
    // DISPLAY TICKET MODAL
    // ==============================================

    if (i.isButton()) {
      return await i.showModal(
        modal(p.id),
      )
    }

    // Validate website configuration before creation.
    const website = new URL(origin)

    check(
      ['https:', 'http:'].includes(website.protocol),
      'The ticket website is not configured correctly.',
      500,
    )

    // ==============================================
    // CREATE DATABASE TICKET
    // ==============================================

    const result = await db.act(
      gid,
      user,
      'open',

      {
        category: 'General',

        subject:
          i.fields.getTextInputValue('subject'),

        text:
          i.fields.getTextInputValue('text'),
      },

      'Discord',

      {
        id: p.id,
        channel: i.channelId,
        message: p.message,
        interaction: i.id,
      },
    )

    // ==============================================
    // PRIVATE CHATROOM CONFIRMATION
    // ==============================================

    const embed = new EmbedBuilder()
      .setColor(0x57f287)

      .setTitle(
        `Ticket #${result.id} created`,
      )

      .setDescription(
        'Your private support chatroom is ready.\n\n' +
        'Click **Open Ticket** below to view your ticket ' +
        'and communicate with the support team.',
      )

      .addFields(
        {
          name: 'Ticket ID',
          value: `#${result.id}`,
          inline: true,
        },
        {
          name: 'Status',
          value: 'Open',
          inline: true,
        },
      )

      .setFooter({
        text: 'Ticketly • Private support',
      })

      .setTimestamp()

    return await i.editReply({
      embeds: [embed],

      components: threadComponents(
        gid,
        result.id,
        website.origin,
      ),

      allowedMentions: {
        parse: [],
      },
    })

  } catch (e) {
    const content = e.publicStatus
      ? e.message
      : 'Unable to complete this ticket request. Please contact a server manager.'

    if (i.deferred || i.replied) {
      await i.editReply({
        content,
        embeds: [],
        components: [],
      }).catch(() => {})
    } else {
      await i.reply({
        content,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {})
    }

    await db.event(
      gid,
      user,
      'Panel request rejected · ' +
        (e.publicStatus || 500),
      'Discord',
    ).catch(() => {})
  }
}