/** CSV export of the community stats (staff only, sent privately). Opens in Google Sheets or Excel. */
import type { Guild } from 'discord.js';
import { isStaff } from '../bot/permissions.js';
import { allMembers } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { toCsv } from '../export/csv.js';
import { dayKey } from '../util/time.js';
import { activeDaysByMember, retentionStatus, stageEventStats, summarizeActivity } from './metrics.js';
import { inviteLabel, period, WINDOWS } from './report.js';
import { trackingSince } from './sync.js';

export interface StatsCsvFiles {
  members: string;
  sessions: string;
  hourly: string;
  stageEvents: string;
  counts: { members: number; sessions: number; hourly: number; stageEvents: number };
}

export async function buildStatsCsv(guild: Guild, days: number, separator = ',', now = new Date()): Promise<StatsCsvFiles> {
  const tz = game().timezone;
  const { today, fromDay, toDay } = period(days, now);
  const since = new Date(now.getTime() - (days + 1) * 86_400_000);
  const guildMembers = await allMembers(guild);
  const [rows, sessions, joins, members, events, tracked] = await Promise.all([
    db().activityHour.findMany({
      where: { dayKey: { gte: fromDay, lte: toDay } },
      orderBy: [{ dayKey: 'asc' }, { hour: 'asc' }],
    }),
    db().voiceSession.findMany({ where: { startedAt: { gte: since } }, orderBy: { startedAt: 'asc' } }),
    db().memberJoin.findMany({ orderBy: { joinedAt: 'asc' } }),
    db().member.findMany({ select: { id: true, username: true, displayName: true, verifiedAt: true } }),
    db().stageEvent.findMany({ where: { startedAt: { gte: since } }, orderBy: { startedAt: 'asc' } }),
    trackingSince(now),
  ]);
  const inPeriodSessions = sessions.filter((s) => {
    const k = dayKey(s.startedAt, tz);
    return k >= fromDay && k <= toDay;
  });
  const byId = new Map(members.map((m) => [m.id, m]));
  const name = (id: string) => {
    const gm = guildMembers.get(id);
    return {
      username: gm?.user.username ?? byId.get(id)?.username ?? '',
      display: gm?.displayName ?? byId.get(id)?.displayName ?? '',
    };
  };
  const channelName = (id: string) => guild.channels.cache.get(id)?.name ?? id;
  const latestJoin = new Map(joins.map((j) => [j.memberId, j])); // ascending → last one wins

  // Retention status needs activity since each member's join; the period's rows are enough for recent joins.
  const active = activeDaysByMember(rows, inPeriodSessions, tz);
  const summary = summarizeActivity(rows, inPeriodSessions, fromDay, toDay, tz);
  const ids = new Set<string>([...guildMembers.filter((m) => !m.user.bot).keys(), ...summary.perMember.keys()]);

  const memberRows = [...ids].map((id) => {
    const t = summary.perMember.get(id);
    const j = latestJoin.get(id);
    const gm = guildMembers.get(id);
    const n = name(id);
    const status = j
      ? retentionStatus({ memberId: id, joinDay: dayKey(j.joinedAt, tz), inviteCode: null }, active, WINDOWS.week, today, tracked)
      : '';
    return [
      id,
      n.username,
      n.display,
      gm ? (isStaff(gm) ? 'yes' : 'no') : '',
      gm ? 'yes' : 'no',
      j?.joinedAt ?? '',
      j ? (j.backfilled ? 'Unknown (before tracking)' : inviteLabel(j.inviteCode)) : '',
      j?.leftAt ?? '',
      byId.get(id)?.verifiedAt ?? '',
      t?.activeDays ?? 0,
      t?.messages ?? 0,
      t?.reactionsGiven ?? 0,
      t?.reactionsReceived ?? 0,
      t?.commands ?? 0,
      t?.voiceMinutes ?? 0,
      t?.stageMinutes ?? 0,
      t?.stageSpeakingMinutes ?? 0,
      j && dayKey(j.joinedAt, tz) >= fromDay ? status : '',
    ];
  });
  memberRows.sort((a, b) => Number(b[9]) - Number(a[9]) || String(a[1]).localeCompare(String(b[1])));

  const sessionRows = sessions.map((s) => [
    s.id,
    s.memberId,
    name(s.memberId).username,
    channelName(s.channelId),
    s.kind === 'STAGE' ? 'Stage' : 'Voice',
    s.startedAt,
    s.endedAt,
    s.minutes,
    s.speakingMinutes,
    s.open ? 'yes' : 'no',
  ]);
  const hourlyRows = rows.map((r) => [
    r.dayKey,
    r.hour,
    r.memberId,
    name(r.memberId).username,
    channelName(r.channelId),
    r.messages,
    r.reactionsGiven,
    r.reactionsReceived,
    r.commands,
  ]);
  const eventRows = events.map((e) => {
    const s = stageEventStats(e, sessions, now);
    return [
      e.topic,
      channelName(e.channelId),
      e.startedAt,
      e.endedAt ?? '',
      s.durationMinutes,
      s.attendees,
      s.peak,
      s.speakers,
      Math.round(s.avgMinutes),
    ];
  });

  return {
    members: toCsv(
      [
        'discord_id',
        'username',
        'display_name',
        'staff',
        'in_server',
        'joined_at',
        'invite',
        'left_at',
        'verified_at',
        'active_days',
        'messages',
        'reactions_given',
        'reactions_received',
        'commands_games',
        'voice_minutes',
        'stage_minutes',
        'stage_speaking_minutes',
        'came_back_week_2',
      ],
      memberRows,
      separator,
    ),
    sessions: toCsv(
      [
        'session_id',
        'discord_id',
        'username',
        'channel',
        'type',
        'started_at',
        'ended_at',
        'minutes',
        'speaking_minutes',
        'still_open',
      ],
      sessionRows,
      separator,
    ),
    hourly: toCsv(
      [
        `day (${tz})`,
        'hour',
        'discord_id',
        'username',
        'channel',
        'messages',
        'reactions_given',
        'reactions_received',
        'commands_games',
      ],
      hourlyRows,
      separator,
    ),
    stageEvents: toCsv(
      ['topic', 'channel', 'started_at', 'ended_at', 'minutes', 'people', 'peak_at_once', 'speakers', 'avg_minutes_per_person'],
      eventRows,
      separator,
    ),
    counts: {
      members: memberRows.length,
      sessions: sessionRows.length,
      hourly: hourlyRows.length,
      stageEvents: eventRows.length,
    },
  };
}
