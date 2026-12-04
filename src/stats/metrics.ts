/**
 * Pure community-stats math: no Discord, no database. Days are "YYYY-MM-DD" keys in game.yml `timezone`.
 *
 * "Active" on a day = the member sent a message, reacted, used a command/game or spent at least a minute in
 * voice or on a Stage. Receiving reactions does not count. Bots can't see who only reads, so readers never count.
 */
import { addDays, dayHour, daysBetween, weekdayOfKey, type Weekday } from '../util/time.js';

export interface HourRow {
  memberId: string;
  channelId: string;
  dayKey: string;
  hour: number;
  messages: number;
  reactionsGiven: number;
  reactionsReceived: number;
  commands: number;
}

export interface SessionRow {
  id?: number;
  memberId: string;
  channelId: string;
  kind: string;
  startedAt: Date;
  endedAt: Date;
  minutes: number;
  speakingMinutes: number;
}

export interface CohortJoin {
  memberId: string;
  /** Join day key. */
  joinDay: string;
  inviteCode: string | null;
}

export interface Rate {
  /** Joins counted (their whole window has passed and was tracked). */
  cohort: number;
  retained: number;
  /** retained / cohort, or null when the cohort is empty. */
  rate: number | null;
}

export const rateOf = (retained: number, cohort: number): Rate => ({
  cohort,
  retained,
  rate: cohort > 0 ? retained / cohort : null,
});

const actions = (r: HourRow) => r.messages + r.reactionsGiven + r.commands;

/** memberId → the days that member was active (activity rows + voice/Stage sessions of a minute or more). */
export function activeDaysByMember(rows: HourRow[], sessions: SessionRow[], timeZone: string): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (memberId: string, day: string) => {
    let set = map.get(memberId);
    if (!set) map.set(memberId, (set = new Set()));
    set.add(day);
  };
  for (const r of rows) if (actions(r) > 0) add(r.memberId, r.dayKey);
  for (const s of sessions) if (s.minutes >= 1) add(s.memberId, dayHour(s.startedAt, timeZone).dayKey);
  return map;
}

export interface RetentionWindow {
  /** First day after joining that counts (1 = the day after the join day). */
  from: number;
  /** Last day after joining that counts (inclusive). */
  to: number;
}

/**
 * Of these joins, how many were active again between `window.from` and `window.to` days after their join day.
 * A join only counts once its whole window is over (before `today`) and the window started on or after
 * `trackingSince` (activity before tracking started is unknown, so it must not count as "not retained").
 */
export function retention(
  joins: CohortJoin[],
  active: Map<string, Set<string>>,
  window: RetentionWindow,
  today: string,
  trackingSince: string,
): Rate {
  let cohort = 0;
  let retained = 0;
  for (const j of joins) {
    const status = retentionStatus(j, active, window, today, trackingSince);
    if (status === 'pending' || status === 'untracked') continue;
    cohort++;
    if (status === 'yes') retained++;
  }
  return rateOf(retained, cohort);
}

/** One join: 'yes' / 'no' (came back in the window or not), 'pending' (window not over), 'untracked'. */
export function retentionStatus(
  j: CohortJoin,
  active: Map<string, Set<string>>,
  window: RetentionWindow,
  today: string,
  trackingSince: string,
): 'yes' | 'no' | 'pending' | 'untracked' {
  if (daysBetween(trackingSince, addDays(j.joinDay, window.from)) < 0) return 'untracked';
  for (const d of active.get(j.memberId) ?? []) {
    const n = daysBetween(j.joinDay, d);
    if (n >= window.from && n <= window.to) return 'yes';
  }
  return daysBetween(addDays(j.joinDay, window.to), today) < 1 ? 'pending' : 'no';
}

/** Share of these joins (joined on or after `trackingSince`) that did anything at all on or after their join day. */
export function activation(joins: CohortJoin[], active: Map<string, Set<string>>, trackingSince: string): Rate {
  const tracked = joins.filter((j) => daysBetween(trackingSince, j.joinDay) >= 0);
  const retained = tracked.filter((j) => [...(active.get(j.memberId) ?? [])].some((d) => d >= j.joinDay)).length;
  return rateOf(retained, tracked.length);
}

/** Groups joins by invite code (null = unknown), keeps the largest `limit` groups, biggest first. */
export function retentionByInvite(
  joins: CohortJoin[],
  active: Map<string, Set<string>>,
  window: RetentionWindow,
  today: string,
  trackingSince: string,
  limit = 6,
): { inviteCode: string | null; rate: Rate }[] {
  const groups = new Map<string | null, CohortJoin[]>();
  for (const j of joins) groups.set(j.inviteCode, [...(groups.get(j.inviteCode) ?? []), j]);
  return [...groups.entries()]
    .map(([inviteCode, list]) => ({ inviteCode, rate: retention(list, active, window, today, trackingSince) }))
    .filter((g) => g.rate.cohort > 0)
    .sort((a, b) => b.rate.cohort - a.rate.cohort || (a.inviteCode ?? '').localeCompare(b.inviteCode ?? ''))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------------------------

export interface Totals {
  messages: number;
  reactionsGiven: number;
  reactionsReceived: number;
  commands: number;
  voiceMinutes: number;
  stageMinutes: number;
  stageSpeakingMinutes: number;
  voiceSessions: number;
  stageSessions: number;
}

export const emptyTotals = (): Totals => ({
  messages: 0,
  reactionsGiven: 0,
  reactionsReceived: 0,
  commands: 0,
  voiceMinutes: 0,
  stageMinutes: 0,
  stageSpeakingMinutes: 0,
  voiceSessions: 0,
  stageSessions: 0,
});

export interface ActivitySummary {
  days: number;
  totals: Totals;
  /** Distinct members active at least once in the period. */
  activeMembers: number;
  /** Average number of members active per day. */
  avgDailyActive: number;
  perMember: Map<string, Totals & { activeDays: number }>;
  /** channelId → messages. */
  perChannel: Map<string, number>;
  /** Voice/Stage channelId → minutes. */
  perVoiceChannel: Map<string, number>;
}

/** Activity of the days from `fromDay` to `toDay` (inclusive). Sessions count on the day they started. */
export function summarizeActivity(
  rows: HourRow[],
  sessions: SessionRow[],
  fromDay: string,
  toDay: string,
  timeZone: string,
): ActivitySummary {
  const days = daysBetween(fromDay, toDay) + 1;
  const inDay = (d: string) => d >= fromDay && d <= toDay;
  const totals = emptyTotals();
  const perMember = new Map<string, Totals & { activeDays: number }>();
  const perChannel = new Map<string, number>();
  const perVoiceChannel = new Map<string, number>();
  const member = (id: string) => {
    let t = perMember.get(id);
    if (!t) perMember.set(id, (t = { ...emptyTotals(), activeDays: 0 }));
    return t;
  };
  const rowsIn = rows.filter((r) => inDay(r.dayKey));
  const sessionsIn = sessions.filter((s) => inDay(dayHour(s.startedAt, timeZone).dayKey));
  for (const r of rowsIn) {
    for (const k of ['messages', 'reactionsGiven', 'reactionsReceived', 'commands'] as const) {
      totals[k] += r[k];
      member(r.memberId)[k] += r[k];
    }
    if (r.messages) perChannel.set(r.channelId, (perChannel.get(r.channelId) ?? 0) + r.messages);
  }
  for (const s of sessionsIn) {
    const t = member(s.memberId);
    if (s.kind === 'STAGE') {
      totals.stageMinutes += s.minutes;
      totals.stageSpeakingMinutes += s.speakingMinutes;
      totals.stageSessions++;
      t.stageMinutes += s.minutes;
      t.stageSpeakingMinutes += s.speakingMinutes;
      t.stageSessions++;
    } else {
      totals.voiceMinutes += s.minutes;
      totals.voiceSessions++;
      t.voiceMinutes += s.minutes;
      t.voiceSessions++;
    }
    perVoiceChannel.set(s.channelId, (perVoiceChannel.get(s.channelId) ?? 0) + s.minutes);
  }
  const active = activeDaysByMember(rowsIn, sessionsIn, timeZone);
  for (const [id, set] of active) member(id).activeDays = set.size;
  const dailyTotal = [...active.values()].reduce((sum, set) => sum + set.size, 0);
  // Members who only RECEIVED reactions are in perMember but not active.
  return {
    days,
    totals,
    activeMembers: active.size,
    avgDailyActive: days > 0 ? dailyTotal / days : 0,
    perMember,
    perChannel,
    perVoiceChannel,
  };
}

// ---------------------------------------------------------------------------------------------
// When: by weekday and hour
// ---------------------------------------------------------------------------------------------

export interface TimePattern {
  /** Actions (messages + reactions given + commands) per weekday. */
  actionsByWeekday: Map<Weekday, number>;
  actionsByHour: number[];
  /** Voice + Stage minutes per weekday / hour (a session is spread over the hours it lasted). */
  voiceByWeekday: Map<Weekday, number>;
  voiceByHour: number[];
}

/** Splits a session's minutes over the local hours it covered. Returns [dayKey, hour, minutes] parts. */
export function spreadSession(s: Pick<SessionRow, 'startedAt' | 'endedAt'>, timeZone: string): [string, number, number][] {
  const parts = new Map<string, [string, number, number]>();
  const STEP = 5 * 60_000;
  for (let t = s.startedAt.getTime(); t < s.endedAt.getTime(); t += STEP) {
    const len = Math.min(STEP, s.endedAt.getTime() - t) / 60_000;
    const { dayKey, hour } = dayHour(new Date(t), timeZone);
    const key = `${dayKey} ${hour}`;
    const p = parts.get(key) ?? [dayKey, hour, 0];
    p[2] += len;
    parts.set(key, p);
  }
  return [...parts.values()];
}

export function timePattern(rows: HourRow[], sessions: SessionRow[], timeZone: string): TimePattern {
  const actionsByWeekday = new Map<Weekday, number>();
  const voiceByWeekday = new Map<Weekday, number>();
  const actionsByHour = Array.from({ length: 24 }, () => 0);
  const voiceByHour = Array.from({ length: 24 }, () => 0);
  for (const r of rows) {
    const n = actions(r);
    if (!n) continue;
    const wd = weekdayOfKey(r.dayKey);
    actionsByWeekday.set(wd, (actionsByWeekday.get(wd) ?? 0) + n);
    actionsByHour[r.hour]! += n;
  }
  for (const s of sessions) {
    for (const [day, hour, minutes] of spreadSession(s, timeZone)) {
      const wd = weekdayOfKey(day);
      voiceByWeekday.set(wd, (voiceByWeekday.get(wd) ?? 0) + minutes);
      voiceByHour[hour]! += minutes;
    }
  }
  return { actionsByWeekday, actionsByHour, voiceByWeekday, voiceByHour };
}

// ---------------------------------------------------------------------------------------------
// Stage events
// ---------------------------------------------------------------------------------------------

export interface StageEventRow {
  id: number;
  channelId: string;
  topic: string;
  startedAt: Date;
  endedAt: Date | null;
}

export interface StageEventStats {
  event: StageEventRow;
  /** Distinct members who were there. */
  attendees: number;
  /** Distinct members who spoke. */
  speakers: number;
  /** Most members there at the same time. */
  peak: number;
  /** Average minutes per attendee during the event. */
  avgMinutes: number;
  durationMinutes: number;
}

/** Attendance of one Stage event, from the Stage sessions in its channel that overlap it. */
export function stageEventStats(event: StageEventRow, sessions: SessionRow[], now = new Date()): StageEventStats {
  const start = event.startedAt.getTime();
  const end = (event.endedAt ?? now).getTime();
  const overlapping = sessions.filter(
    (s) => s.kind === 'STAGE' && s.channelId === event.channelId && s.startedAt.getTime() < end && s.endedAt.getTime() > start,
  );
  const minutesBy = new Map<string, number>();
  const points: [number, number][] = [];
  for (const s of overlapping) {
    const a = Math.max(start, s.startedAt.getTime());
    const b = Math.min(end, s.endedAt.getTime());
    minutesBy.set(s.memberId, (minutesBy.get(s.memberId) ?? 0) + (b - a) / 60_000);
    points.push([a, 1], [b, -1]);
  }
  points.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let current = 0;
  let peak = 0;
  for (const [, d] of points) peak = Math.max(peak, (current += d));
  const attendees = minutesBy.size;
  const total = [...minutesBy.values()].reduce((a, b) => a + b, 0);
  return {
    event,
    attendees,
    speakers: new Set(overlapping.filter((s) => s.speakingMinutes > 0).map((s) => s.memberId)).size,
    peak,
    avgMinutes: attendees ? total / attendees : 0,
    durationMinutes: Math.round((end - start) / 60_000),
  };
}

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

/** Change from `previous` to `current` as a fraction (0.12 = +12%); null when there is nothing to compare with. */
export function change(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}

/** The `n` biggest entries of a map, biggest first (ties by key, so the order is stable). */
export function topEntries<K extends string>(map: Map<K, number>, n: number): [K, number][] {
  return [...map.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n);
}

/**
 * Which invite a new member used: the invite whose use count went up since the last snapshot.
 * If none went up, an invite that disappeared (a limited invite deleted at its last use) is the answer.
 * Returns null when it is not clear (several changed at once, or nothing changed).
 */
export function diffInviteUses(before: Map<string, number>, after: Map<string, number>): string | null {
  const increased = [...after.entries()].filter(([code, uses]) => uses > (before.get(code) ?? 0)).map(([c]) => c);
  if (increased.length === 1) return increased[0]!;
  if (increased.length > 1) return null;
  const gone = [...before.keys()].filter((code) => !after.has(code));
  return gone.length === 1 ? gone[0]! : null;
}
