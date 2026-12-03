import type { GuildMember, GuildTextBasedChannel } from 'discord.js';
import { UserError } from '../bot/commands.js';
import { channelMatches, identity, resolveChannel } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { recordInteraction } from '../cards/service.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { awardPoints, type AwardResult } from '../economy/ledger.js';
import { dayKey } from '../util/time.js';
import type { GameReward } from './logic.js';

const today = () => dayKey(new Date(), game().timezone);

export async function playsUsed(memberId: string): Promise<number> {
  const row = await db().gameDaily.findUnique({ where: { memberId_dayKey: { memberId, dayKey: today() } } });
  return row?.plays ?? 0;
}

export async function playsLeft(memberId: string): Promise<number> {
  return Math.max(0, game().spades.playsPerDay - (await playsUsed(memberId)));
}

/** Uses one of today's plays. Returns the plays left afterwards, or throws if none are left. */
export async function consumePlay(member: GuildMember): Promise<number> {
  const limit = game().spades.playsPerDay;
  const key = { memberId_dayKey: { memberId: member.id, dayKey: today() } };
  const left = await db().$transaction(async (tx) => {
    const row = await tx.gameDaily.findUnique({ where: key });
    if ((row?.plays ?? 0) >= limit) return -1;
    const updated = await tx.gameDaily.upsert({
      where: key,
      create: { memberId: member.id, dayKey: key.memberId_dayKey.dayKey, plays: 1 },
      update: { plays: { increment: 1 } },
    });
    return limit - updated.plays;
  });
  if (left < 0) throw new UserError(`You used all **${limit}** arcade plays for today. Come back tomorrow! 🌙`);
  await recordInteraction(identity(member), 'gamesPlayed');
  return left;
}

/** Gives back a play (rock-paper-scissors ties do not count). */
export async function refundPlay(memberId: string): Promise<void> {
  await db().gameDaily.updateMany({
    where: { memberId, dayKey: today(), plays: { gt: 0 } },
    data: { plays: { decrement: 1 } },
  });
}

/** Throws if games are disabled or the command is used outside the arcade channel. */
export function assertArcadeChannel(channel: GuildTextBasedChannel): void {
  if (!game().spades.enabled) throw new UserError('Mini-games are disabled right now.');
  const ref = game().channels.arcade;
  const arcade = resolveChannel(channel.guild, ref);
  const id = channel.isThread() ? (channel.parentId ?? channel.id) : channel.id;
  if (arcade && !channelMatches(channel.guild, id, ref)) throw new UserError(`Mini-games are played in ${arcade}.`);
}

/** Converts a game reward into ♠ points (an "instant" reward is worth one full card). */
export async function rewardSpades(
  member: GuildMember,
  reward: GameReward,
  channel: GuildTextBasedChannel,
): Promise<AwardResult | null> {
  const cfg = game().spades;
  const points = reward.instant ? cfg.pointsPerCard : reward.points;
  if (points <= 0) return null;
  const res = await awardPoints(identity(member), 'spades', points, {
    pointsPerCard: cfg.pointsPerCard,
    maxCardsPerDay: cfg.maxCardsPerDay,
  });
  await announceGrants(channel, member, res.granted, 'winning in the arcade ♠');
  return res;
}

export function rewardLine(reward: GameReward, res: AwardResult | null, left: number): string {
  const cfg = game().spades;
  const parts: string[] = [];
  if (reward.instant) parts.push('💥 **Jackpot!** Worth a full ♠ card.');
  else if (reward.points > 0) parts.push(`+${reward.points} ♠ point${reward.points > 1 ? 's' : ''}`);
  if (res) {
    if (res.granted.length) parts.push(`🃏 You earned **${res.granted.map((g) => g.card.label).join(', ')}**!`);
    else if (res.capped) parts.push(`(daily ♠ card limit reached: points are kept for tomorrow)`);
    else parts.push(`♠ ${res.balance}/${res.pointsPerCard} towards your next spade`);
  }
  parts.push(`· ${left}/${cfg.playsPerDay} plays left today`);
  return parts.join(' ');
}
