/**
 * ♥ Hearts: chat activity.
 * - A qualifying message (long enough, not repeated, not too fast) = pointsPerMessage.
 * - A reaction received from another verified member = pointsPerReactionReceived
 *   (max N reactions counted per message).
 * - A reaction GIVEN to another member's recent message = pointsPerReactionGiven, for the first
 *   2 emoji per post, with a small daily cap so it can't be farmed.
 */
import { createHash } from 'node:crypto';
import type { Guild, Message, MessageReaction, PartialMessageReaction, PartialUser, User } from 'discord.js';
import { isVerified } from '../bot/permissions.js';
import { channelInList, identity } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { recordInteraction } from '../cards/service.js';
import { game, type GameConfig } from '../config/game.js';
import { db } from '../db/prisma.js';
import { dayKey } from '../util/time.js';
import { awardPoints } from './ledger.js';

/** Lower-case text without links, mentions, custom emoji and punctuation. */
export function normalizeForHearts(text: string): string {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/<a?:\w+:\d+>/g, ' ')
    .replace(/<[@#][!&]?\d+>/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function qualifies(text: string, cfg: Pick<GameConfig['hearts'], 'minChars' | 'minWords'>) {
  const normalized = normalizeForHearts(text);
  const words = normalized ? normalized.split(' ').length : 0;
  return { ok: normalized.length >= cfg.minChars && words >= cfg.minWords, normalized };
}

export const fingerprint = (normalized: string) => createHash('sha1').update(normalized).digest('hex').slice(0, 20);

export function heartsChannelAllowed(guild: Guild, channelId: string, parentId: string | null): boolean {
  const cfg = game().hearts;
  const ids = [channelId, ...(parentId ? [parentId] : [])];
  if (cfg.channels.length > 0) return ids.some((id) => channelInList(guild, id, cfg.channels));
  return !ids.some((id) => channelInList(guild, id, cfg.excludedChannels));
}

async function addDailyHeartPoints(memberId: string, points: number) {
  const key = dayKey(new Date(), game().timezone);
  await db().dailyActivity.upsert({
    where: { memberId_dayKey: { memberId, dayKey: key } },
    create: { memberId, dayKey: key, heartPoints: points },
    update: { heartPoints: { increment: points } },
  });
}

const caps = () => ({ pointsPerCard: game().hearts.pointsPerCard, maxCardsPerDay: game().hearts.maxCardsPerDay });

export async function onMessageForHearts(message: Message<true>): Promise<void> {
  const cfg = game().hearts;
  if (!cfg.enabled || !message.member) return;
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  if (!heartsChannelAllowed(message.guild, message.channelId, parentId)) return;
  if (!isVerified(message.member)) return;

  const q = qualifies(message.content, cfg);
  if (!q.ok) return;
  const hash = fingerprint(q.normalized);
  const memberId = message.author.id;

  const recent = await db().activityFingerprint.findMany({
    where: { memberId },
    orderBy: { id: 'desc' },
    take: Math.max(1, cfg.duplicateWindow),
  });
  const last = recent[0];
  if (last && Date.now() - last.at.getTime() < cfg.cooldownSeconds * 1000) return;
  if (cfg.duplicateWindow > 0 && recent.some((r) => r.hash === hash)) return;

  await db().activityFingerprint.create({ data: { memberId, hash } });
  const oldest = recent[cfg.duplicateWindow - 1];
  if (recent.length >= cfg.duplicateWindow && oldest) {
    await db().activityFingerprint.deleteMany({ where: { memberId, id: { lte: oldest.id } } });
  }

  const who = identity(message.member);
  await recordInteraction(who, 'qualifyingMessages');
  await addDailyHeartPoints(memberId, cfg.pointsPerMessage);
  const res = await awardPoints(who, 'hearts', cfg.pointsPerMessage, caps());
  await announceGrants(message.channel, message.member, res.granted, 'being active in the chat ♥');
}

/**
 * Claims "reaction given" points for a reactor, atomically. Returns the points to award (0 = nothing).
 * Every member can earn them on any post (no limit on how many people), for their first
 * `maxReactionsGivenPerMessage` different emoji on that post, up to `maxReactionGivenPointsPerDay` a day.
 * Removing and re-adding the same emoji never pays twice.
 */
export async function claimReactionGiven(input: {
  messageId: string;
  reactorId: string;
  authorId: string;
  emoji: string;
  now?: Date;
}): Promise<number> {
  const cfg = game().hearts;
  if (cfg.pointsPerReactionGiven <= 0 || cfg.maxReactionsGivenPerMessage <= 0) return 0;
  const today = dayKey(input.now ?? new Date(), game().timezone);
  const { messageId, reactorId, emoji } = input;
  return db().$transaction(async (tx) => {
    const already = await tx.reactionGiven.findUnique({
      where: { messageId_reactorId_emoji: { messageId, reactorId, emoji } },
    });
    if (already) return 0;
    const onThisPost = await tx.reactionGiven.count({ where: { messageId, reactorId } });
    if (onThisPost >= cfg.maxReactionsGivenPerMessage) return 0;
    const sum = await tx.reactionGiven.aggregate({ where: { reactorId, dayKey: today }, _sum: { points: true } });
    const left = cfg.maxReactionGivenPointsPerDay - (sum._sum.points ?? 0);
    const points = Math.round(Math.min(cfg.pointsPerReactionGiven, left) * 1000) / 1000;
    if (points <= 0) return 0;
    await tx.reactionGiven.create({
      data: { messageId, reactorId, emoji, authorId: input.authorId, dayKey: today, points },
    });
    return points;
  });
}

/** Claims a "reaction received" credit for the author. False if the message is full or this reactor already counted. */
async function claimReactionReceived(messageId: string, reactorId: string, authorId: string): Promise<boolean> {
  const cfg = game().hearts;
  if (cfg.pointsPerReactionReceived <= 0) return false;
  const counted = await db().reactionCredit.count({ where: { messageId } });
  if (counted >= cfg.maxReactionsCountedPerMessage) return false;
  try {
    await db().reactionCredit.create({ data: { messageId, reactorId, authorId } });
    return true;
  } catch {
    return false; // this person already reacted to this message
  }
}

/**
 * A reaction on another verified member's message in a ♥ channel can pay two people:
 * - the AUTHOR (reaction received, messages up to 7 days old, first N reactors), and
 * - the REACTOR (reaction given, messages up to 48 h old, first 2 emoji per post, daily cap).
 */
export async function onReactionForHearts(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<void> {
  const cfg = game().hearts;
  if (!cfg.enabled || (cfg.pointsPerReactionReceived <= 0 && cfg.pointsPerReactionGiven <= 0)) return;
  const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!message?.inGuild() || !message.author || message.author.bot || message.author.id === user.id) return;
  const ageMs = Date.now() - message.createdTimestamp;
  const receivedOk = ageMs <= 7 * 86_400_000;
  const givenOk = ageMs <= cfg.reactionGivenMaxAgeHours * 3_600_000;
  if (!receivedOk && !givenOk) return;
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  if (!heartsChannelAllowed(message.guild, message.channelId, parentId)) return;

  const [reactor, author] = await Promise.all([
    message.guild.members.fetch(user.id).catch(() => undefined),
    message.guild.members.fetch(message.author.id).catch(() => undefined),
  ]);
  if (!reactor || !author || !isVerified(reactor) || !isVerified(author)) return;

  if (receivedOk && (await claimReactionReceived(message.id, reactor.id, author.id))) {
    const who = identity(author);
    await recordInteraction(who, 'reactionsReceived');
    await addDailyHeartPoints(author.id, cfg.pointsPerReactionReceived);
    const res = await awardPoints(who, 'hearts', cfg.pointsPerReactionReceived, caps());
    await announceGrants(message.channel, author, res.granted, 'getting reactions on your messages ♥');
  }

  if (givenOk) {
    const emoji = reaction.emoji.id ?? reaction.emoji.name ?? '?';
    const points = await claimReactionGiven({ messageId: message.id, reactorId: reactor.id, authorId: author.id, emoji });
    if (points > 0) {
      const who = identity(reactor);
      await recordInteraction(who, 'reactionsGiven');
      await addDailyHeartPoints(reactor.id, points);
      const res = await awardPoints(who, 'hearts', points, caps());
      await announceGrants(message.channel, reactor, res.granted, "reacting to other members' posts ♥");
    }
  }
}
