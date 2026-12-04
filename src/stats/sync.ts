import type { Guild } from 'discord.js';
import { allMembers } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { logger } from '../util/logger.js';
import { dayKey } from '../util/time.js';

const TRACKING_SINCE = 'stats.trackingSince';

/**
 * The first day activity was recorded. Retention only counts windows from this day on, because before it
 * we don't know who was active (that must not count as "didn't come back").
 */
export async function trackingSince(now = new Date()): Promise<string> {
  const row = await db().guildSetting.findUnique({ where: { key: TRACKING_SINCE } });
  return row?.value ?? dayKey(now, game().timezone);
}

/**
 * Runs when the bot starts:
 * - remembers the day tracking started (first start only);
 * - members already in the server without an open join get one with their real Discord join date
 *   (`backfilled`, invite unknown), so retention works for people who joined before this feature;
 * - open joins of members who left while the bot was offline are closed.
 */
export async function syncMembers(guild: Guild, now = new Date()): Promise<void> {
  if (!game().stats.enabled) return;
  await db().guildSetting.upsert({
    where: { key: TRACKING_SINCE },
    create: { key: TRACKING_SINCE, value: dayKey(now, game().timezone) },
    update: {},
  });

  const members = await allMembers(guild);
  const humans = members.filter((m) => !m.user.bot);
  const open = await db().memberJoin.findMany({ where: { leftAt: null }, select: { id: true, memberId: true } });
  const openIds = new Set(open.map((o) => o.memberId));

  const missing = [...humans.values()].filter((m) => !openIds.has(m.id));
  for (const m of missing) {
    await db().memberJoin.create({ data: { memberId: m.id, joinedAt: m.joinedAt ?? now, backfilled: true } });
  }
  const gone = open.filter((o) => !humans.has(o.memberId)).map((o) => o.id);
  if (gone.length) await db().memberJoin.updateMany({ where: { id: { in: gone } }, data: { leftAt: now } });

  if (missing.length || gone.length) {
    logger.info({ added: missing.length, closed: gone.length }, 'Community stats: member list synced');
  }
}
