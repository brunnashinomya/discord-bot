/**
 * Weekly community report: posted once a week (game.yml stats.weeklyReport: day + hour in `timezone`)
 * in stats.weeklyReport.channel, or #mod-log when that is empty. The bot checks every 10 minutes; the week
 * it last posted is saved, so a restart never posts twice. If the bot was offline at the hour, it posts
 * as soon as it is back the same day.
 */
import type { Guild } from 'discord.js';
import { resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { logger } from '../util/logger.js';
import { localWeekdayHour, weekKey } from '../util/time.js';
import { communityEmbeds } from './embeds.js';
import { buildCommunityReport } from './report.js';

const LAST_REPORT = 'stats.lastWeeklyReport';
const CHECK_EVERY_MS = 10 * 60_000;

/** True when the weekly report is due: the right day, at or after the hour, and not posted this week yet. */
export function weeklyReportDue(now: Date, lastWeek: string | null): boolean {
  const cfg = game();
  if (!cfg.stats.enabled || !cfg.stats.weeklyReport.enabled) return false;
  const { weekday, hour } = localWeekdayHour(now, cfg.timezone);
  if (weekday !== cfg.stats.weeklyReport.day || hour < cfg.stats.weeklyReport.hour) return false;
  return lastWeek !== weekKey(now, cfg.timezone);
}

/** Posts the weekly report if it is due. Returns true when it was posted. */
export async function postWeeklyReportIfDue(guild: Guild, now = new Date()): Promise<boolean> {
  const last = await db().guildSetting.findUnique({ where: { key: LAST_REPORT } });
  if (!weeklyReportDue(now, last?.value ?? null)) return false;

  const cfg = game();
  const ref = cfg.stats.weeklyReport.channel || cfg.channels.modLog;
  const channel = resolveTextChannel(guild, ref);
  if (!channel) {
    logger.warn(`Weekly community report: channel "${ref}" not found (game.yml stats.weeklyReport.channel)`);
    return false;
  }
  const report = await buildCommunityReport(guild, 7, now);
  for (const embed of communityEmbeds(report, '📊 Weekly community report')) {
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  }
  const week = weekKey(now, cfg.timezone);
  await db().guildSetting.upsert({
    where: { key: LAST_REPORT },
    create: { key: LAST_REPORT, value: week },
    update: { value: week },
  });
  logger.info(`Weekly community report posted in #${channel.name}`);
  return true;
}

let timer: NodeJS.Timeout | undefined;

export function startWeeklyReport(guild: Guild): void {
  if (timer) clearInterval(timer);
  const check = () =>
    void postWeeklyReportIfDue(guild).catch((err: unknown) => logger.error({ err }, 'Weekly community report failed'));
  check();
  timer = setInterval(check, CHECK_EVERY_MS);
  timer.unref();
}
