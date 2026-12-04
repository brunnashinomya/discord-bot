/**
 * Loads the stats data from the database and turns it into reports (numbers only; embeds.ts formats them).
 * Used by the staff stats commands, the CSV export and the weekly report.
 */
import type { Collection, Guild, GuildMember } from 'discord.js';
import { isStaff } from '../bot/permissions.js';
import { allMembers } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { addDays, dayHour, dayKey } from '../util/time.js';
import { inviteTrackingAvailable, VANITY } from './invites.js';
import {
  activation,
  activeDaysByMember,
  retention,
  retentionByInvite,
  retentionStatus,
  stageEventStats,
  summarizeActivity,
  timePattern,
  topEntries,
  type ActivitySummary,
  type CohortJoin,
  type HourRow,
  type Rate,
  type SessionRow,
  type StageEventStats,
  type TimePattern,
} from './metrics.js';
import { trackingSince as getTrackingSince } from './sync.js';

/** Retention windows, in days after the join day. "7-day retention" follows Discord's own definition. */
export const WINDOWS = {
  nextDay: { from: 1, to: 1 },
  week: { from: 7, to: 13 },
  month: { from: 30, to: 36 },
} as const;

export function inviteLabel(code: string | null): string {
  if (code === null) return 'Unknown';
  const labels = game().stats.inviteLabels;
  if (code === VANITY) return labels[VANITY] ?? 'Custom URL';
  return labels[code] ?? `discord.gg/${code}`;
}

/** The period: the `days` complete days before today (today is still running, so it is left out). */
export function period(days: number, now = new Date()) {
  const today = dayKey(now, game().timezone);
  return { today, fromDay: addDays(today, -days), toDay: addDays(today, -1) };
}

/** Members in the server: humans, and the staff ids to leave out (when stats.excludeStaff). */
async function serverMembers(guild: Guild): Promise<{ humans: Collection<string, GuildMember>; excluded: Set<string> }> {
  const members = await allMembers(guild);
  const excluded = new Set<string>(game().stats.excludeStaff ? [...members.filter((m) => !m.user.bot && isStaff(m)).keys()] : []);
  return { humans: members.filter((m) => !m.user.bot && !excluded.has(m.id)), excluded };
}

const since = (now: Date, days: number) => new Date(now.getTime() - (days + 1) * 86_400_000);

// ---------------------------------------------------------------------------------------------
// Whole community
// ---------------------------------------------------------------------------------------------

export interface CommunityReport {
  days: number;
  fromDay: string;
  toDay: string;
  /** Members in the server now (bots out; staff out when stats.excludeStaff). */
  members: number;
  joined: number;
  left: number;
  /** Of the members who joined in the period, how many passed verification. */
  verifiedJoiners: number;
  current: ActivitySummary;
  previous: ActivitySummary;
  /** Distinct members active in the last 30 days. */
  monthlyActive: number;
  /** Members in the server with no activity in the last 30 days. */
  quietMembers: number;
  nextDay: Rate;
  /** 7-day retention of the latest full week of joiners (joined 14–20 days ago). */
  week: Rate;
  /** 7-day retention of the last 4 full weeks of joiners (joined 14–41 days ago): steadier with few members. */
  week4: Rate;
  month: Rate;
  /** New members in the period who did anything at all. */
  activation: Rate;
  byInvite: { label: string; rate: Rate }[];
  pattern: TimePattern;
  stageEvents: StageEventStats[];
  trackingSince: string;
  staffExcluded: boolean;
  inviteTracking: boolean;
}

export async function buildCommunityReport(guild: Guild, days: number, now = new Date()): Promise<CommunityReport> {
  const cfg = game();
  const tz = cfg.timezone;
  const { today, fromDay, toDay } = period(days, now);
  const lookback = Math.max(2 * days, 43); // 30-day retention looks at people who joined 37–43 days ago
  const { humans, excluded } = await serverMembers(guild);

  const [hourRows, sessionRows, joinRows, events, tracked] = await Promise.all([
    db().activityHour.findMany({ where: { dayKey: { gte: addDays(today, -lookback) } } }),
    db().voiceSession.findMany({ where: { startedAt: { gte: since(now, lookback) } } }),
    db().memberJoin.findMany({
      where: { OR: [{ joinedAt: { gte: since(now, lookback) } }, { leftAt: { gte: since(now, lookback) } }] },
    }),
    db().stageEvent.findMany({ where: { startedAt: { gte: since(now, days) } }, orderBy: { startedAt: 'desc' } }),
    getTrackingSince(now),
  ]);
  const rows = hourRows.filter((r) => !excluded.has(r.memberId));
  const sessions = sessionRows.filter((s) => !excluded.has(s.memberId));
  const joins = joinRows
    .filter((j) => !excluded.has(j.memberId))
    .map((j) => ({ ...j, joinDay: dayKey(j.joinedAt, tz), leftDay: j.leftAt ? dayKey(j.leftAt, tz) : null }));
  const active = activeDaysByMember(rows, sessions, tz);

  const cohort = (fromAgo: number, toAgo: number): CohortJoin[] =>
    joins
      .filter((j) => j.joinDay >= addDays(today, -fromAgo) && j.joinDay <= addDays(today, -toAgo))
      .map((j) => ({ memberId: j.memberId, joinDay: j.joinDay, inviteCode: j.backfilled ? null : j.inviteCode }));

  const joinedInPeriod = joins.filter((j) => j.joinDay >= fromDay && j.joinDay <= toDay);
  const verified = await db().member.count({
    where: { id: { in: [...new Set(joinedInPeriod.map((j) => j.memberId))] }, verifiedAt: { not: null } },
  });
  const monthly = summarizeActivity(rows, sessions, addDays(today, -30), toDay, tz);
  const monthlyIds = new Set([...monthly.perMember.entries()].filter(([, t]) => t.activeDays > 0).map(([id]) => id));
  const fourWeeks = cohort(41, 14);
  const inPeriod = (d: Date) => {
    const k = dayKey(d, tz);
    return k >= fromDay && k <= toDay;
  };

  return {
    days,
    fromDay,
    toDay,
    members: humans.size,
    joined: joinedInPeriod.length,
    left: joins.filter((j) => j.leftDay && j.leftDay >= fromDay && j.leftDay <= toDay).length,
    verifiedJoiners: verified,
    current: summarizeActivity(rows, sessions, fromDay, toDay, tz),
    previous: summarizeActivity(rows, sessions, addDays(fromDay, -days), addDays(fromDay, -1), tz),
    monthlyActive: monthlyIds.size,
    quietMembers: [...humans.keys()].filter((id) => !monthlyIds.has(id)).length,
    nextDay: retention(cohort(8, 2), active, WINDOWS.nextDay, today, tracked),
    week: retention(cohort(20, 14), active, WINDOWS.week, today, tracked),
    week4: retention(fourWeeks, active, WINDOWS.week, today, tracked),
    month: retention(cohort(43, 37), active, WINDOWS.month, today, tracked),
    activation: activation(
      joinedInPeriod.map((j) => ({ memberId: j.memberId, joinDay: j.joinDay, inviteCode: j.inviteCode })),
      active,
      tracked,
    ),
    byInvite: retentionByInvite(fourWeeks, active, WINDOWS.week, today, tracked).map((g) => ({
      label: inviteLabel(g.inviteCode),
      rate: g.rate,
    })),
    pattern: timePattern(
      rows.filter((r) => r.dayKey >= fromDay && r.dayKey <= toDay),
      sessions.filter((s) => inPeriod(s.startedAt)),
      tz,
    ),
    // Stage attendance includes staff: hosts and speakers are often the team.
    stageEvents: events.map((e) => stageEventStats(e, sessionRows, now)),
    trackingSince: tracked,
    staffExcluded: cfg.stats.excludeStaff,
    inviteTracking: inviteTrackingAvailable(),
  };
}

// ---------------------------------------------------------------------------------------------
// One member
// ---------------------------------------------------------------------------------------------

export interface MemberReport {
  memberId: string;
  days: number;
  fromDay: string;
  toDay: string;
  /** Latest join (null = never seen join, e.g. stats were off). */
  join: { joinedAt: Date; inviteLabel: string; leftAt: Date | null; backfilled: boolean } | null;
  joins: number;
  verifiedAt: Date | null;
  /** 7-day retention of the latest join. */
  cameBack: 'yes' | 'no' | 'pending' | 'untracked' | null;
  totals: ActivitySummary['totals'] & { activeDays: number };
  /** Last moment the member did something (message/reaction/command hour, or end of a voice session). */
  lastActive: Date | null;
  topChannels: [string, number][];
  topVoiceChannels: [string, number][];
  pattern: TimePattern;
  recentSessions: SessionRow[];
}

export async function buildMemberReport(memberId: string, days: number, now = new Date()): Promise<MemberReport> {
  const tz = game().timezone;
  const { today, fromDay, toDay } = period(days, now);
  const joins = await db().memberJoin.findMany({ where: { memberId }, orderBy: { joinedAt: 'desc' } });
  const latest = joins[0];
  // From the start of the period, or from the latest join if earlier (to check if they came back in week 2).
  const startDay = latest && dayKey(latest.joinedAt, tz) < fromDay ? dayKey(latest.joinedAt, tz) : fromDay;
  const startAt = latest && latest.joinedAt < since(now, days) ? latest.joinedAt : since(now, days);
  const [rows, allSessions, member, lastRow, lastSession, tracked] = await Promise.all([
    db().activityHour.findMany({ where: { memberId, dayKey: { gte: startDay } } }),
    db().voiceSession.findMany({ where: { memberId, startedAt: { gte: startAt } }, orderBy: { startedAt: 'desc' } }),
    db().member.findUnique({ where: { id: memberId } }),
    db().activityHour.findFirst({
      where: { memberId, OR: [{ messages: { gt: 0 } }, { reactionsGiven: { gt: 0 } }, { commands: { gt: 0 } }] },
      orderBy: [{ dayKey: 'desc' }, { hour: 'desc' }],
    }),
    db().voiceSession.findFirst({ where: { memberId }, orderBy: { endedAt: 'desc' } }),
    getTrackingSince(now),
  ]);
  const summary = summarizeActivity(rows, allSessions, fromDay, toDay, tz);
  const totals = summary.perMember.get(memberId) ?? { ...summary.totals, activeDays: 0 };
  const active = activeDaysByMember(rows, allSessions, tz);
  const lastRowAt = lastRow ? hourStart(lastRow.dayKey, lastRow.hour, tz) : null;
  const lastActive = [lastRowAt, lastSession?.endedAt ?? null]
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const inPeriodRows = rows.filter((r) => r.dayKey >= fromDay && r.dayKey <= toDay);
  const inPeriodSessions = allSessions.filter((s) => {
    const k = dayKey(s.startedAt, tz);
    return k >= fromDay && k <= toDay;
  });
  const perChannel = new Map<string, number>();
  for (const r of inPeriodRows) {
    const n = r.messages + r.reactionsGiven + r.commands;
    if (n) perChannel.set(r.channelId, (perChannel.get(r.channelId) ?? 0) + n);
  }
  return {
    memberId,
    days,
    fromDay,
    toDay,
    join: latest
      ? {
          joinedAt: latest.joinedAt,
          inviteLabel: latest.backfilled ? 'Unknown (joined before tracking)' : inviteLabel(latest.inviteCode),
          leftAt: latest.leftAt,
          backfilled: latest.backfilled,
        }
      : null,
    joins: joins.length,
    verifiedAt: member?.verifiedAt ?? null,
    cameBack: latest
      ? retentionStatus(
          { memberId, joinDay: dayKey(latest.joinedAt, tz), inviteCode: null },
          active,
          WINDOWS.week,
          today,
          tracked,
        )
      : null,
    totals,
    lastActive: lastActive ?? null,
    topChannels: topEntries(perChannel, 5),
    topVoiceChannels: topEntries(summary.perVoiceChannel, 3),
    pattern: timePattern(inPeriodRows, inPeriodSessions, tz),
    recentSessions: allSessions.slice(0, 8),
  };
}

/** Start of a local hour as a Date (exact for whole-hour time zones such as UTC). */
function hourStart(day: string, hour: number, tz: string): Date {
  const guess = new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);
  // Shift by the zone's offset at that moment so the local day/hour match.
  const local = dayHour(guess, tz);
  const diffH = (Date.parse(`${local.dayKey}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 3_600_000 + local.hour - hour;
  return new Date(guess.getTime() - diffH * 3_600_000);
}

// ---------------------------------------------------------------------------------------------
// Top lists, voice log, Stage events
// ---------------------------------------------------------------------------------------------

export const TOP_METRICS = [
  'messages',
  'reactions-given',
  'reactions-received',
  'commands',
  'voice',
  'stage',
  'active-days',
] as const;
export type TopMetric = (typeof TOP_METRICS)[number];

export const TOP_METRIC_LABEL: Record<TopMetric, string> = {
  messages: '💬 Messages',
  'reactions-given': '❤️ Reactions given',
  'reactions-received': '🌟 Reactions received',
  commands: '🎮 Commands & games',
  voice: '🔊 Voice minutes',
  stage: '🎙️ Stage minutes',
  'active-days': '📅 Active days',
};

export async function buildTopList(
  guild: Guild,
  metric: TopMetric,
  days: number,
  limit = 10,
  now = new Date(),
): Promise<[string, number][]> {
  const tz = game().timezone;
  const { fromDay, toDay } = period(days, now);
  const { excluded } = await serverMembers(guild);
  const [rows, sessions] = await Promise.all([
    db().activityHour.findMany({ where: { dayKey: { gte: fromDay, lte: toDay } } }),
    db().voiceSession.findMany({ where: { startedAt: { gte: since(now, days) } } }),
  ]);
  const s = summarizeActivity(rows, sessions, fromDay, toDay, tz);
  const pick: Record<TopMetric, (t: ActivitySummary['totals'] & { activeDays: number }) => number> = {
    messages: (t) => t.messages,
    'reactions-given': (t) => t.reactionsGiven,
    'reactions-received': (t) => t.reactionsReceived,
    commands: (t) => t.commands,
    voice: (t) => t.voiceMinutes,
    stage: (t) => t.stageMinutes,
    'active-days': (t) => t.activeDays,
  };
  const values = new Map<string, number>();
  for (const [id, t] of s.perMember) if (!excluded.has(id)) values.set(id, pick[metric](t));
  return topEntries(values, limit);
}

export async function voiceLog(days: number, memberId?: string, limit = 20, now = new Date()): Promise<SessionRow[]> {
  return db().voiceSession.findMany({
    where: { startedAt: { gte: since(now, days) }, ...(memberId ? { memberId } : {}) },
    orderBy: { startedAt: 'desc' },
    take: limit,
  });
}

export async function stageEvents(days: number, now = new Date()): Promise<StageEventStats[]> {
  const events = await db().stageEvent.findMany({
    where: { startedAt: { gte: since(now, days) } },
    orderBy: { startedAt: 'desc' },
    take: 15,
  });
  if (!events.length) return [];
  const sessions = await db().voiceSession.findMany({
    where: { kind: 'STAGE', endedAt: { gte: events.at(-1)!.startedAt } },
  });
  return events.map((e) => stageEventStats(e, sessions, now));
}

export type { HourRow };
