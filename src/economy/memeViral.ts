/**
 * ♦ Viral memes: when enough distinct members react to a meme in #memes, the author earns extra ♦ points.
 * Each tier in `diamonds.viralTiers` (default 5 and 10 reactors) pays `pointsPerViralTier` once.
 * This does NOT need a moderator approval and the order does not matter: a meme can go viral first
 * and be approved later (or never). With the defaults: approval 1 + 5 reactors 1 + 10 reactors 1 = 3 pts = 1 ♦ card.
 */
import type { Guild, Message, MessageReaction, PartialMessageReaction } from 'discord.js';
import { isModerator, isVerified } from '../bot/permissions.js';
import { channelMatches, identity } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { emojiMatches } from '../util/emoji.js';
import { logger } from '../util/logger.js';
import { claimRewardSlot } from './approvals.js';
import { awardPoints } from './ledger.js';

/** Reactions on memes older than this no longer count toward the viral tiers. */
const MAX_AGE_MS = 7 * 86_400_000;

export const viralKind = (tierIndex: number) => `MEME_VIRAL_${tierIndex + 1}` as const;

/** Tiers (0-based indexes, ascending thresholds) reached by `reactors` that are not paid yet. */
export function tiersToPay(tiers: number[], reactors: number, alreadyPaid: Set<number>): number[] {
  return [...tiers]
    .map((threshold, i) => ({ threshold, i }))
    .sort((a, b) => a.threshold - b.threshold)
    .filter(({ threshold, i }) => reactors >= threshold && !alreadyPaid.has(i))
    .map(({ i }) => i);
}

/**
 * Distinct verified members who reacted, not counting the author or bots. One person with five different
 * emoji counts once. A moderator whose only reaction is the approval emoji is not counted: that is an
 * approval, not a "like". A regular member reacting with the same emoji does count.
 */
async function distinctVerifiedReactors(message: Message<true>, guild: Guild): Promise<number> {
  const likers = new Set<string>();
  const approvers = new Set<string>();
  for (const r of message.reactions.cache.values()) {
    const target = emojiMatches(r.emoji, game().diamonds.approveEmoji) ? approvers : likers;
    const users = await r.users.fetch({ limit: 100 }).catch(() => undefined);
    users?.forEach((u) => {
      if (!u.bot && u.id !== message.author.id) target.add(u.id);
    });
  }
  const ids = new Set([...likers, ...approvers]);
  if (ids.size === 0) return 0;
  const members = await guild.members.fetch({ user: [...ids] }).catch(() => undefined);
  if (!members) return 0;
  return members.filter((m) => isVerified(m) && (likers.has(m.id) || !isModerator(m))).size;
}

/** Runs on every reaction added in #memes, including the approval emoji. */
export async function onReactionForMemeViral(reaction: MessageReaction | PartialMessageReaction): Promise<void> {
  const cfg = game().diamonds;
  if (!cfg.enabled || cfg.viralTiers.length === 0 || cfg.pointsPerViralTier <= 0) return;
  const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!message?.inGuild() || !message.author || message.author.bot) return;
  if (Date.now() - message.createdTimestamp > MAX_AGE_MS) return;
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  const memes = game().channels.memes;
  const inMemes =
    channelMatches(message.guild, message.channelId, memes) || (!!parentId && channelMatches(message.guild, parentId, memes));
  if (!inMemes) return;

  // Cheap check first: stop before calling Discord if every tier is already paid.
  const paidRows = await db().rewardedMessage.findMany({
    where: { messageId: message.id, kind: { startsWith: 'MEME_VIRAL_' } },
  });
  const paid = new Set(paidRows.map((r) => Number(r.kind.replace('MEME_VIRAL_', '')) - 1));
  if (cfg.viralTiers.every((_, i) => paid.has(i))) return;

  const author = await message.guild.members.fetch(message.author.id).catch(() => undefined);
  if (!author || !isVerified(author)) return;

  const reactors = await distinctVerifiedReactors(message, message.guild);
  let points = 0;
  for (const i of tiersToPay(cfg.viralTiers, reactors, paid)) {
    if (await claimRewardSlot(message.id, viralKind(i), author.id, cfg.pointsPerViralTier)) points += cfg.pointsPerViralTier;
  }
  if (points <= 0) return;

  const res = await awardPoints(identity(author), 'diamonds', points, {
    pointsPerCard: cfg.pointsPerCard,
    maxCardsPerDay: cfg.maxCardsPerDay,
  });
  logger.info({ author: author.id, reactors, points }, 'Meme went viral');
  if (res.granted.length) await announceGrants(message.channel, author, res.granted, 'your meme went viral ♦🔥');
  else {
    await message.react('🔥').catch(() => undefined);
    if (res.capped) await message.react('⏳').catch(() => undefined);
  }
}
