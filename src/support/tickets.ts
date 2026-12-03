/**
 * Support tickets: a panel with an "Open a ticket" button in the support channel. Each ticket is a
 * private thread inside that channel: only the member, the bot and people with Manage Threads there
 * (Team and Moderators, set by /setup-server) can see it. New tickets are announced in the team chat.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThreadAutoArchiveDuration,
  type BaseMessageOptions,
  type GuildMember,
  type TextChannel,
  type ThreadChannel,
} from 'discord.js';
import { onComponent, UserError } from '../bot/commands.js';
import { modLog } from '../bot/modlog.js';
import { isStaff } from '../bot/permissions.js';
import { resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { logger } from '../util/logger.js';

const PANEL_TITLE = '🎫 Need help?';

/** Account issues go to the website messenger (the support team's inbox), not to Discord. */
function helpCentreLine(): string {
  const { name, websiteUrl, helpCentreUrl } = game().brand;
  const site = websiteUrl ? `[${name}](${websiteUrl})` : name;
  const guides = helpCentreUrl ? ` Guides: [Help Centre](${helpCentreUrl}).` : '';
  return `💳 Account, deposit or withdrawal issue? Send us a message on ${site}, so we can check your account safely.${guides}`;
}

/** The pinned panel in the support channel. */
export function ticketPanel(): BaseMessageOptions {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(PANEL_TITLE)
    .setDescription(
      [
        'Press **Open a ticket** to talk privately with the team. Only you and the team can see it.',
        '',
        'Use it for the Discord server: rewards and giveaways, VIP, verification problems, or to report scams, spam and impersonators.',
        helpCentreLine(),
        '',
        '🛡️ The team will never ask for your password, 2FA code or wallet keys.',
      ].join('\n'),
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('ticket:open').setLabel('Open a ticket').setEmoji('🎫').setStyle(ButtonStyle.Primary),
  );
  return { embeds: [embed], components: [row] };
}

function ticketModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId('ticket:submit')
    .setTitle('Open a ticket')
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('subject')
          .setLabel('Subject')
          .setPlaceholder('e.g. I did not receive my giveaway reward')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('details')
          .setLabel('Details (never share passwords or codes)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(1000),
      ),
    );
}

/** "ticket-brunna" (thread names are limited to 100 characters). */
export function ticketThreadName(username: string): string {
  return `ticket-${username}`.slice(0, 100);
}

async function openTicket(member: GuildMember, channel: TextChannel, subject: string, details: string): Promise<ThreadChannel> {
  const name = ticketThreadName(member.user.username);
  const active = await channel.threads.fetchActive();
  const existing = active.threads.find((t) => t.parentId === channel.id && t.name === name);
  if (existing) throw new UserError(`You already have an open ticket: ${existing}`);

  const thread = await channel.threads.create({
    name,
    type: ChannelType.PrivateThread,
    invitable: false,
    autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
    reason: `Ticket opened by ${member.user.tag}`,
  });
  await thread.members.add(member.id);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🎫 ${subject}`)
    .setDescription(
      [
        details || '*No details given.*',
        '',
        `Thanks ${member}! A team member will answer here. Only you and the team can see this thread.`,
        helpCentreLine(),
      ].join('\n'),
    )
    .setFooter({ text: 'Press Close when your question is solved.' });
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:close:${member.id}`)
      .setLabel('Close ticket')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Secondary),
  );
  await thread.send({ content: `${member}`, embeds: [embed], components: [row], allowedMentions: { users: [member.id] } });

  const teamChat = resolveTextChannel(member.guild, game().channels.teamChat);
  await teamChat
    ?.send({ content: `🎫 New ticket from ${member}: **${subject}** → ${thread}`, allowedMentions: { parse: [] } })
    .catch((err) => logger.warn({ err }, 'Could not announce the ticket in the team chat'));
  await modLog(member.guild, `🎫 ${member} opened a ticket: **${subject}** → ${thread}`);
  return thread;
}

export function registerTicketHandlers(): void {
  onComponent('ticket', async (interaction, [action, openerId]) => {
    if (action === 'open' && interaction.isButton()) {
      await interaction.showModal(ticketModal());
      return;
    }

    if (action === 'submit' && interaction.isModalSubmit()) {
      const channel = interaction.channel;
      if (channel?.type !== ChannelType.GuildText) throw new UserError('Tickets can only be opened from the support channel.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const subject = interaction.fields.getTextInputValue('subject').trim();
      const details = interaction.fields.getTextInputValue('details').trim();
      const thread = await openTicket(interaction.member, channel, subject, details);
      await interaction.editReply(`✅ Your ticket is open: ${thread}`);
      return;
    }

    if (action === 'close' && interaction.isButton()) {
      const thread = interaction.channel;
      if (!thread?.isThread()) return;
      if (interaction.user.id !== openerId && !isStaff(interaction.member)) {
        throw new UserError('Only the member who opened this ticket or the team can close it.');
      }
      await interaction.reply({ content: `🔒 Ticket closed by ${interaction.member}.`, allowedMentions: { parse: [] } });
      await thread.setLocked(true, 'Ticket closed').catch((err) => logger.warn({ err }, 'Could not lock ticket'));
      await thread.setArchived(true, 'Ticket closed').catch((err) => logger.warn({ err }, 'Could not archive ticket'));
      await modLog(interaction.guild, `🔒 ${interaction.member} closed the ticket ${thread}.`);
    }
  });
}
