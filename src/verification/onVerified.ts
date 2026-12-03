import { EmbedBuilder, type GuildMember, type PartialGuildMember } from 'discord.js';
import { modLog } from '../bot/modlog.js';
import { identity, resolveRole, resolveTextChannel } from '../bot/resolve.js';
import { ensureMember } from '../cards/service.js';
import { giveAlphaTester } from '../members/alphaTester.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { logger } from '../util/logger.js';

function hasRole(member: GuildMember | PartialGuildMember, ref: string): boolean | undefined {
  if (!ref) return undefined;
  const role = resolveRole(member.guild, ref);
  if (!role || member.partial) return undefined;
  return member.roles.cache.has(role.id);
}

interface RoleState {
  verified?: boolean;
  unverified?: boolean;
}

/**
 * What a role change means (undefined = unknown, e.g. the old member was not cached):
 * - 'verified': the Verified role was just added → welcome DM + mod-log.
 * - 'grant': the Unverified role was just removed (a verification bot such as Security finished)
 *   and the member has no Verified role yet → this bot gives Verified, which then counts as 'verified'.
 */
export function verificationChange(before: RoleState, after: RoleState): 'verified' | 'grant' | null {
  if (after.verified && before.verified !== true) return 'verified';
  if (after.verified === false && before.unverified === true && after.unverified === false) return 'grant';
  return null;
}

/**
 * Single path for every verification provider: Captcha.bot, Security, Double Counter or our
 * Turnstile page all end with the Verified role being added (by them, or by us when they only
 * remove Unverified), and Discord then sends a guildMemberUpdate event.
 */
export async function onMemberUpdate(oldMember: GuildMember | PartialGuildMember, newMember: GuildMember): Promise<void> {
  if (newMember.user.bot) return;
  const { verified, unverified } = game().roles;
  const change = verificationChange(
    { verified: hasRole(oldMember, verified), unverified: hasRole(oldMember, unverified) },
    { verified: hasRole(newMember, verified), unverified: hasRole(newMember, unverified) },
  );
  if (change === 'verified') await handleMemberVerified(newMember);
  if (change === 'grant') {
    const role = resolveRole(newMember.guild, verified)!;
    await newMember.roles.add(role, `Verification finished (${unverified} removed)`).catch(async (err: Error) => {
      await modLog(
        newMember.guild,
        `⚠️ ${newMember} finished verification but I could not give **${role.name}**: ${err.message}`,
      );
    });
  }
}

export async function handleMemberVerified(member: GuildMember): Promise<void> {
  const alpha = await giveAlphaTester(member);
  const row = await ensureMember(identity(member));
  if (row.verifiedAt) return; // already welcomed
  await db().member.update({ where: { id: member.id }, data: { verifiedAt: new Date() } });

  const ch = game().channels;
  const signup = resolveTextChannel(member.guild, ch.registration);
  const cards = resolveTextChannel(member.guild, ch.cards);
  const embed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(`✅ Welcome to ${member.guild.name}!`)
    .setDescription(
      [
        'You are verified and every channel is now unlocked. 🎰',
        '',
        `1. ${signup ? `${signup}` : '#rewards-signup'}: register the email of your ${game().brand.name} account so we can send you rewards from giveaways, events and the card game.`,
        `2. Card drops appear in chat: be the first to react with ${game().drops.claimEmoji} to grab them.`,
        `3. ${cards ? `${cards}` : '#cards'}: type \`${game().prefix}cards\` to see your collection and \`${game().prefix}cards-rules\` to learn how to earn cards.`,
        ...(alpha
          ? [
              '',
              `🧪 You're an **${game().roles.alphaTester}**: everyone here during alpha gets the role. After launch it becomes your **OG** badge, proof you were here from the beginning, helping build ${game().brand.name}.`,
            ]
          : []),
      ].join('\n'),
    );
  await member.send({ embeds: [embed] }).catch(() => logger.debug(`Could not DM ${member.user.tag} (DMs closed)`));
  await modLog(member.guild, `✅ ${member} passed human verification.`, 0x57f287);
}

/** A new member arrived: create their row so they show up in the database. */
export async function onMemberJoin(member: GuildMember): Promise<void> {
  if (member.user.bot) return;
  await ensureMember(identity(member));
}
