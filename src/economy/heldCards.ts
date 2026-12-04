/**
 * Held cards: a card earned while a daily/weekly limit was reached waits in the member's points (⏳),
 * at most one per suit. It is paid automatically when the limit resets: at 00:00 in game.yml `timezone`
 * (weekly limits reset on Monday at 00:00), and once when the bot starts, in case it was offline then.
 */
import type { Guild } from 'discord.js';
import { identity, resolveTextChannel } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { SUITS, type Suit } from '../cards/deck.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { logger } from '../util/logger.js';
import { dayKey, msUntilNextDay, weekKey } from '../util/time.js';
import { applyPoints, awardPoints, suitCaps } from './ledger.js';

const SYMBOL: Record<Suit, string> = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' };

/** Members whose held points can be turned into a card right now (the limit has reset). */
export async function membersWithPayableCards(suit: Suit, now = new Date()): Promise<string[]> {
  const caps = suitCaps(suit);
  const tz = game().timezone;
  const today = dayKey(now, tz);
  const thisWeek = weekKey(now, tz);
  const rows = await db().pointLedger.findMany({ where: { suit, points: { gte: caps.pointsPerCard - 1e-9 } } });
  return rows.filter((row) => applyPoints(row, 0, caps, today, thisWeek).cards > 0).map((row) => row.memberId);
}

/** Pays every held card that its limit now allows. Returns how many cards were paid. */
export async function payHeldCards(guild: Guild): Promise<number> {
  const cfg = game();
  const channel = resolveTextChannel(guild, cfg.channels.cards);
  let paid = 0;
  for (const suit of SUITS) {
    if (!cfg[suit].enabled) continue;
    for (const memberId of await membersWithPayableCards(suit)) {
      const member = await guild.members.fetch(memberId).catch(() => undefined);
      if (!member) continue; // left the server: the points stay in case they come back
      const res = await awardPoints(identity(member), suit, 0);
      paid += res.granted.length;
      if (channel) await announceGrants(channel, member, res.granted, `a ${SYMBOL[suit]} card held by the limit, now paid`);
    }
  }
  if (paid) logger.info({ paid }, 'Held cards paid');
  return paid;
}

let timer: NodeJS.Timeout | undefined;

/** Runs payHeldCards now (catch-up after a restart), then every day at 00:00 in the configured time zone. */
export function startHeldCardsPayout(guild: Guild): void {
  const run = () =>
    payHeldCards(guild).catch((err: unknown) => {
      logger.error({ err }, 'Paying held cards failed');
    });
  const scheduleNext = () => {
    if (timer) clearTimeout(timer);
    // A few seconds past midnight, so the new day has surely started.
    timer = setTimeout(
      () => {
        void run().finally(scheduleNext);
      },
      msUntilNextDay(new Date(), game().timezone) + 5_000,
    );
    timer.unref();
  };
  void run();
  scheduleNext();
}
