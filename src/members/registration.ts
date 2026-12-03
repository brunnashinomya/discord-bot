import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type BaseMessageOptions,
  type GuildMember,
} from 'discord.js';
import { onComponent, UserError } from '../bot/commands.js';
import { modLog } from '../bot/modlog.js';
import { identity, resolveRole } from '../bot/resolve.js';
import { ensureMember } from '../cards/service.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { logger } from '../util/logger.js';

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[a-z]{2,}$/i;

/** Lower-cases and validates an email. Returns null if it is not a plausible address. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

/** "bruno@example.com" -> "b****@example.com" (for confirmations shown on screen). */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(3, user.length - 1))}@${domain}`;
}

/** Shown on the panel and in every registration confirmation. */
export function consentText(): string {
  const brand = game().brand.name;
  return (
    `By registering, you agree that the ${brand} team can see this email and use it to credit your rewards ` +
    `(giveaways, events, card game) to the ${brand} account with this email and to contact you about them. ` +
    'You can delete it at any time with /unregister.'
  );
}

export async function registerEmail(member: GuildMember, raw: string): Promise<string> {
  const email = normalizeEmail(raw);
  if (!email) throw new UserError('That does not look like a valid email address.');
  const owner = await db().member.findUnique({ where: { email } });
  if (owner && owner.id !== member.id) throw new UserError('This email is already registered by another member.');

  const existing = await ensureMember(identity(member));
  const now = new Date();
  await db().member.update({
    where: { id: member.id },
    data: { email, emailConsentAt: now, registeredAt: existing.registeredAt ?? now },
  });

  const role = resolveRole(member.guild, game().roles.player);
  if (role && !member.roles.cache.has(role.id)) {
    await member.roles.add(role, 'Registered as Player').catch((err) => logger.warn({ err }, 'Could not add Player role'));
  }
  // The full email is shown here on purpose: #mod-log is staff-only and the team needs it to credit rewards.
  const change = existing.email
    ? existing.email === email
      ? `registered again with the same email \`${email}\``
      : `updated their email: \`${existing.email}\` → \`${email}\``
    : `registered as **Player** with \`${email}\``;
  await modLog(member.guild, `📝 ${member} ${change}.`, 0x57f287);
  return email;
}

export async function unregister(member: GuildMember): Promise<boolean> {
  const row = await db().member.findUnique({ where: { id: member.id } });
  if (!row?.email) return false;
  await db().member.update({
    where: { id: member.id },
    data: { email: null, emailConsentAt: null, registeredAt: null },
  });
  const role = resolveRole(member.guild, game().roles.player);
  if (role && member.roles.cache.has(role.id)) {
    await member.roles.remove(role, 'Unregistered').catch((err) => logger.warn({ err }, 'Could not remove Player role'));
  }
  await modLog(member.guild, `🗑️ ${member} unregistered and their email was deleted.`, 0xed4245);
  return true;
}

/** The pinned panel in the registration channel (🎁│rewards-signup). */
export function registrationPanel(): BaseMessageOptions {
  const brand = game().brand.name;
  const embed = new EmbedBuilder()
    .setColor(0xf2c14e)
    .setTitle('🎁 Register for rewards')
    .setDescription(
      [
        `Register **the email of your ${brand} account** to receive rewards from giveaways, events and the card game.`,
        `Rewards are credited to the ${brand} account with this email. If you are not registered, or the email does not match an account, we can't send your reward.`,
        '',
        'You also get the **Player** role. Changed your email? Just register again.',
        '',
        `🔒 ${consentText()}`,
      ].join('\n'),
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('register:open').setLabel('Register my email').setEmoji('📝').setStyle(ButtonStyle.Success),
  );
  return { embeds: [embed], components: [row] };
}

export function emailModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId('register:submit')
    .setTitle('Register for rewards')
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('email')
          .setLabel(`Email of your ${game().brand.name} account`.slice(0, 45))
          .setPlaceholder('you@example.com')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(254),
      ),
    );
}

export function registerComponentHandlers(): void {
  onComponent('register', async (interaction, [action]) => {
    if (action === 'open' && interaction.isButton()) {
      await interaction.showModal(emailModal());
      return;
    }
    if (action === 'submit' && interaction.isModalSubmit()) {
      const email = await registerEmail(interaction.member, interaction.fields.getTextInputValue('email'));
      await interaction.reply({
        content: `✅ You are registered as a **Player** with \`${maskEmail(email)}\`. Use \`/unregister\` to delete it at any time.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  });
}
