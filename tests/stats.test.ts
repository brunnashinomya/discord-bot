import { readFileSync } from 'node:fs';
import { Collection, type Guild } from 'discord.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGameConfig, setGameConfig } from '../src/config/game.js';
import type { Db } from '../src/db/prisma.js';
import { buildStatsCsv } from '../src/stats/export.js';
import {
  activation,
  activeDaysByMember,
  diffInviteUses,
  retention,
  retentionByInvite,
  retentionStatus,
  spreadSession,
  stageEventStats,
  summarizeActivity,
  timePattern,
  type HourRow,
  type SessionRow,
} from '../src/stats/metrics.js';
import { buildCommunityReport, buildMemberReport, buildTopList, inviteLabel } from '../src/stats/report.js';
import { weeklyReportDue } from '../src/stats/schedule.js';
import { addActivity, flushVoiceSessions, onVoiceStateUpdate, sessionMinutes } from '../src/stats/tracker.js';
import { ChannelType, type VoiceState } from 'discord.js';
import { communityEmbeds, hourSpark, memberEmbed, weekdayBars } from '../src/stats/embeds.js';
import { addDays, daysBetween, localWeekdayHour, weekdayOfKey } from '../src/util/time.js';
import { setupTestDb } from './helpers/testDb.js';

const UTC = 'UTC';

beforeAll(() => setGameConfig(parseGameConfig(readFileSync('config/game.yml', 'utf8'))));
const row = (memberId: string, dayKey: string, p: Partial<HourRow> = {}): HourRow => ({
  memberId,
  channelId: 'c1',
  dayKey,
  hour: 12,
  messages: 1,
  reactionsGiven: 0,
  reactionsReceived: 0,
  commands: 0,
  ...p,
});
const session = (memberId: string, start: string, end: string, p: Partial<SessionRow> = {}): SessionRow => {
  const startedAt = new Date(start);
  const endedAt = new Date(end);
  return {
    memberId,
    channelId: 'v1',
    kind: 'VOICE',
    startedAt,
    endedAt,
    minutes: Math.floor((endedAt.getTime() - startedAt.getTime()) / 60_000),
    speakingMinutes: 0,
    ...p,
  };
};

describe('date helpers', () => {
  it('adds days and counts days between keys, across months', () => {
    expect(addDays('2026-11-28', 7)).toBe('2026-12-05');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(daysBetween('2026-11-28', '2026-12-05')).toBe(7);
    expect(daysBetween('2026-12-05', '2026-11-28')).toBe(-7);
  });

  it('knows the weekday and hour in a time zone', () => {
    expect(weekdayOfKey('2026-12-07')).toBe('monday');
    expect(localWeekdayHour(new Date('2026-12-07T09:30:00Z'), UTC)).toEqual({ weekday: 'monday', hour: 9 });
    expect(localWeekdayHour(new Date('2026-12-07T23:30:00Z'), 'Europe/Madrid')).toEqual({ weekday: 'tuesday', hour: 0 });
  });
});

describe('retention', () => {
  const today = '2026-12-30';
  const week = { from: 7, to: 13 };

  it('counts a member who came back on days 7–13 after joining', () => {
    const active = activeDaysByMember(
      [row('a', '2026-12-01'), row('a', '2026-12-09'), row('b', '2026-12-01'), row('b', '2026-12-05')],
      [],
      UTC,
    );
    const joins = [
      { memberId: 'a', joinDay: '2026-12-01', inviteCode: 'x' },
      { memberId: 'b', joinDay: '2026-12-01', inviteCode: 'x' },
    ];
    expect(retention(joins, active, week, today, '2026-11-01')).toEqual({ cohort: 2, retained: 1, rate: 0.5 });
  });

  it('leaves out joins whose window is not over, or was not tracked', () => {
    const active = new Map<string, Set<string>>();
    const j = (joinDay: string) => ({ memberId: 'a', joinDay, inviteCode: null });
    expect(retentionStatus(j('2026-12-20'), active, week, today, '2026-11-01')).toBe('pending');
    expect(retentionStatus(j('2026-12-16'), active, week, today, '2026-11-01')).toBe('no'); // window ended 29 Dec
    expect(retentionStatus(j('2026-12-01'), active, week, today, '2026-12-10')).toBe('untracked');
    expect(retention([j('2026-12-20'), j('2026-12-01')], active, week, today, '2026-12-10').cohort).toBe(0);
  });

  it('is "yes" as soon as the member comes back, even before the window ends', () => {
    const active = new Map([['a', new Set(['2026-12-27'])]]);
    expect(retentionStatus({ memberId: 'a', joinDay: '2026-12-20', inviteCode: null }, active, week, today, '2026-11-01')).toBe(
      'yes',
    );
  });

  it('voice and Stage count as active, receiving reactions does not', () => {
    const active = activeDaysByMember(
      [row('a', '2026-12-09', { messages: 0, reactionsReceived: 5 })],
      [session('b', '2026-12-09T20:00:00Z', '2026-12-09T20:30:00Z')],
      UTC,
    );
    expect(active.has('a')).toBe(false);
    expect([...active.get('b')!]).toEqual(['2026-12-09']);
  });

  it('activation = new members who did anything at all', () => {
    const active = new Map([['a', new Set(['2026-12-10'])]]);
    const joins = [
      { memberId: 'a', joinDay: '2026-12-10', inviteCode: null },
      { memberId: 'b', joinDay: '2026-12-10', inviteCode: null },
    ];
    expect(activation(joins, active, '2026-12-01')).toEqual({ cohort: 2, retained: 1, rate: 0.5 });
  });

  it('groups retention by invite, biggest first', () => {
    const active = new Map([
      ['a', new Set(['2026-12-09'])],
      ['c', new Set(['2026-12-09'])],
    ]);
    const joins = [
      { memberId: 'a', joinDay: '2026-12-01', inviteCode: 'x' },
      { memberId: 'b', joinDay: '2026-12-01', inviteCode: 'x' },
      { memberId: 'c', joinDay: '2026-12-01', inviteCode: 'y' },
    ];
    expect(retentionByInvite(joins, active, week, today, '2026-11-01')).toEqual([
      { inviteCode: 'x', rate: { cohort: 2, retained: 1, rate: 0.5 } },
      { inviteCode: 'y', rate: { cohort: 1, retained: 1, rate: 1 } },
    ]);
  });
});

describe('activity summary', () => {
  it('adds up every counter and splits voice from Stage', () => {
    const s = summarizeActivity(
      [
        row('a', '2026-12-01', { messages: 3, reactionsGiven: 2 }),
        row('a', '2026-12-02', { messages: 1, channelId: 'c2' }),
        row('b', '2026-12-02', { messages: 0, reactionsReceived: 4 }),
        row('a', '2026-11-30', { messages: 99 }), // outside the period
      ],
      [
        session('a', '2026-12-01T10:00:00Z', '2026-12-01T10:45:00Z'),
        session('c', '2026-12-02T18:00:00Z', '2026-12-02T19:00:00Z', { kind: 'STAGE', channelId: 's1', speakingMinutes: 20 }),
      ],
      '2026-12-01',
      '2026-12-02',
      UTC,
    );
    expect(s.totals).toMatchObject({
      messages: 4,
      reactionsGiven: 2,
      reactionsReceived: 4,
      voiceMinutes: 45,
      stageMinutes: 60,
      stageSpeakingMinutes: 20,
      voiceSessions: 1,
      stageSessions: 1,
    });
    expect(s.activeMembers).toBe(2); // a and c; b only received reactions
    expect(s.avgDailyActive).toBe(1.5); // day 1: a · day 2: a, c
    expect(s.perMember.get('a')!.activeDays).toBe(2);
    expect(s.perMember.get('b')!.reactionsReceived).toBe(4);
    expect(s.perChannel.get('c1')).toBe(3);
    expect(s.perVoiceChannel.get('s1')).toBe(60);
  });
});

describe('when: time patterns', () => {
  it('spreads a session over the hours it lasted', () => {
    const parts = spreadSession(session('a', '2026-12-07T18:40:00Z', '2026-12-07T20:10:00Z'), UTC);
    expect(parts).toEqual([
      ['2026-12-07', 18, 20],
      ['2026-12-07', 19, 60],
      ['2026-12-07', 20, 10],
    ]);
  });

  it('builds weekday and hour totals', () => {
    const p = timePattern(
      [row('a', '2026-12-07', { hour: 9, messages: 2, reactionsGiven: 1 })],
      [session('a', '2026-12-08T21:00:00Z', '2026-12-08T21:30:00Z')],
      UTC,
    );
    expect(p.actionsByWeekday.get('monday')).toBe(3);
    expect(p.actionsByHour[9]).toBe(3);
    expect(p.voiceByWeekday.get('tuesday')).toBe(30);
    expect(p.voiceByHour[21]).toBe(30);
    expect(weekdayBars(p.actionsByWeekday)).toContain('mon ██████████');
    expect(hourSpark(p.actionsByHour)).toContain('09:00');
  });
});

describe('Stage events', () => {
  it('counts people, peak at once, speakers and average stay', () => {
    const event = {
      id: 1,
      channelId: 's1',
      topic: 'AMA',
      startedAt: new Date('2026-12-07T18:00:00Z'),
      endedAt: new Date('2026-12-07T19:00:00Z'),
    };
    const stage = (who: string, a: string, b: string, speaking = 0) =>
      session(who, `2026-12-07T${a}:00Z`, `2026-12-07T${b}:00Z`, { kind: 'STAGE', channelId: 's1', speakingMinutes: speaking });
    const s = stageEventStats(event, [
      stage('host', '17:50', '19:05', 60),
      stage('a', '18:00', '18:30'),
      stage('b', '18:20', '18:50'),
      stage('c', '19:30', '19:40'), // after the event
      session('d', '2026-12-07T18:10:00Z', '2026-12-07T18:20:00Z'), // normal voice, not the Stage
    ]);
    expect(s.attendees).toBe(3);
    expect(s.peak).toBe(3); // host + a + b between 18:20 and 18:30
    expect(s.speakers).toBe(1);
    expect(s.avgMinutes).toBe(40); // (60 + 30 + 30) / 3
    expect(s.durationMinutes).toBe(60);
  });
});

describe('invites and sessions', () => {
  it('finds the invite whose count went up', () => {
    const before = new Map([
      ['a', 3],
      ['b', 1],
    ]);
    expect(
      diffInviteUses(
        before,
        new Map([
          ['a', 3],
          ['b', 2],
        ]),
      ),
    ).toBe('b');
    expect(
      diffInviteUses(
        before,
        new Map([
          ['a', 4],
          ['b', 2],
        ]),
      ),
    ).toBeNull(); // two at once: unclear
    expect(diffInviteUses(before, new Map([['a', 3]]))).toBe('b'); // last use deleted the invite
    expect(
      diffInviteUses(
        before,
        new Map([
          ['a', 3],
          ['b', 1],
          ['new', 1],
        ]),
      ),
    ).toBe('new');
    expect(diffInviteUses(before, before)).toBeNull();
  });

  it('counts session and speaking minutes', () => {
    const start = Date.parse('2026-12-07T18:00:00Z');
    const s = { startedAt: start, speakingMs: 10 * 60_000, speakingSince: start + 40 * 60_000 };
    expect(sessionMinutes(s, start + 50 * 60_000)).toEqual({ minutes: 50, speakingMinutes: 20 });
  });
});

// ---------------------------------------------------------------------------------------------
// With the database (real migrations)
// ---------------------------------------------------------------------------------------------

let t: ReturnType<typeof setupTestDb>;
let prisma: Db;

const fakeGuild = (ids: string[]) =>
  ({
    id: 'g1',
    // Empty member cache, so allMembers() downloads the list (fetch).
    memberCount: ids.length,
    members: {
      cache: new Collection(),
      fetch: async () =>
        new Collection(
          ids.map((id) => [
            id,
            {
              id,
              displayName: `name${id}`,
              user: { bot: false, username: `user${id}` },
              permissions: { has: () => false },
              roles: { cache: new Collection() },
              guild: { roles: { cache: new Collection() } },
            },
          ]),
        ),
    },
    channels: { cache: new Collection() },
  }) as unknown as Guild;

describe('stats with the database', () => {
  beforeAll(() => {
    t = setupTestDb((cfg) => {
      cfg.stats.excludeStaff = false;
    });
    prisma = t.prisma;
  });
  afterAll(async () => t.cleanup());
  beforeEach(async () => {
    await prisma.activityHour.deleteMany({});
    await prisma.voiceSession.deleteMany({});
    await prisma.memberJoin.deleteMany({});
    await prisma.stageEvent.deleteMany({});
    await prisma.guildSetting.deleteMany({});
  });

  it('adds activity per member, channel and hour', async () => {
    const at = new Date('2026-12-07T18:15:00Z');
    await addActivity('a', 'c1', 'messages', 1, at);
    await addActivity('a', 'c1', 'messages', 1, at);
    await Promise.all([1, 2, 3].map(() => addActivity('a', 'c1', 'reactionsGiven', 1, at)));
    await addActivity('a', 'c1', 'messages', 1, new Date('2026-12-07T19:01:00Z'));
    const rows = await prisma.activityHour.findMany({ orderBy: { hour: 'asc' } });
    expect(rows.map((r) => [r.dayKey, r.hour, r.messages, r.reactionsGiven])).toEqual([
      ['2026-12-07', 18, 2, 3],
      ['2026-12-07', 19, 1, 0],
    ]);
  });

  it('builds the community report, member report, top list and CSV', async () => {
    const now = new Date('2026-12-30T12:00:00Z');
    await prisma.guildSetting.create({ data: { key: 'stats.trackingSince', value: '2026-11-01' } });
    await prisma.memberJoin.createMany({
      data: [
        { memberId: 'a', joinedAt: new Date('2026-12-12T10:00:00Z'), inviteCode: 'xbio' },
        { memberId: 'b', joinedAt: new Date('2026-12-12T11:00:00Z'), inviteCode: 'xbio' },
        { memberId: 'c', joinedAt: new Date('2026-12-25T11:00:00Z'), leftAt: new Date('2026-12-27T09:00:00Z') },
      ],
    });
    await addActivity('a', 'c1', 'messages', 5, new Date('2026-12-12T12:00:00Z'));
    await addActivity('a', 'c1', 'messages', 2, new Date('2026-12-20T12:00:00Z')); // day 8: came back
    await addActivity('b', 'c1', 'messages', 1, new Date('2026-12-12T12:00:00Z'));
    await addActivity('a', 'c2', 'reactionsGiven', 4, new Date('2026-12-26T21:00:00Z'));
    await addActivity('b', 'c2', 'reactionsReceived', 4, new Date('2026-12-26T21:00:00Z'));
    await prisma.voiceSession.create({
      data: {
        memberId: 'b',
        channelId: 's1',
        kind: 'STAGE',
        startedAt: new Date('2026-12-28T18:00:00Z'),
        endedAt: new Date('2026-12-28T19:00:00Z'),
        minutes: 60,
        speakingMinutes: 15,
        open: false,
      },
    });
    await prisma.stageEvent.create({
      data: {
        instanceId: 'i1',
        channelId: 's1',
        topic: 'Launch AMA',
        startedAt: new Date('2026-12-28T18:00:00Z'),
        endedAt: new Date('2026-12-28T19:00:00Z'),
      },
    });
    t.cfg.stats.inviteLabels = { xbio: 'X bio' };

    const guild = fakeGuild(['a', 'b']);
    const r = await buildCommunityReport(guild, 7, now);
    expect(r.members).toBe(2);
    expect(r.joined).toBe(1); // c, 25 Dec
    expect(r.left).toBe(1);
    expect(r.current.activeMembers).toBe(2); // a reacted, b on the Stage
    expect(r.current.totals.stageMinutes).toBe(60);
    expect(r.week).toEqual({ cohort: 2, retained: 1, rate: 0.5 }); // a and b joined 12 Dec; only a came back
    expect(r.byInvite).toEqual([{ label: 'X bio', rate: { cohort: 2, retained: 1, rate: 0.5 } }]);
    expect(r.stageEvents[0]).toMatchObject({ attendees: 1, peak: 1, speakers: 1 });
    const embeds = communityEmbeds(r).map((e) => JSON.stringify(e.toJSON()));
    expect(embeds[0]).toContain('**50%** (1/2)');
    expect(embeds[1]).toContain('Launch AMA');

    const m = await buildMemberReport('a', 30, now);
    expect(m.join?.inviteLabel).toBe('X bio');
    expect(m.cameBack).toBe('yes');
    expect(m.totals).toMatchObject({ messages: 7, reactionsGiven: 4, activeDays: 3 });
    expect(m.lastActive?.toISOString()).toBe('2026-12-26T21:00:00.000Z');
    expect(JSON.stringify(memberEmbed(m, 'Ana').toJSON())).toContain('came back in their 2nd week');

    const mb = await buildMemberReport('b', 30, now);
    expect(mb.cameBack).toBe('no');
    expect(mb.totals).toMatchObject({ reactionsReceived: 4, stageMinutes: 60, stageSpeakingMinutes: 15 });
    expect(mb.recentSessions).toHaveLength(1);

    expect(await buildTopList(guild, 'messages', 30, 10, now)).toEqual([
      ['a', 7],
      ['b', 1],
    ]);
    expect(await buildTopList(guild, 'stage', 7, 10, now)).toEqual([['b', 60]]);

    const csv = await buildStatsCsv(guild, 30, ',', now);
    expect(csv.counts).toMatchObject({ sessions: 1, stageEvents: 1 });
    expect(csv.members.split('\r\n')[0]).toContain('reactions_received');
    expect(csv.stageEvents).toContain('Launch AMA');
  });

  it('records voice and Stage sessions with times, speaking minutes, and channel switches', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const state = (channelId: string | null, type = ChannelType.GuildVoice, suppress = true) =>
        ({
          id: 'v',
          channelId,
          channel: channelId ? { type } : null,
          suppress,
          guild: { afkChannelId: 'afk' },
          member: { user: { bot: false } },
        }) as unknown as VoiceState;
      const at = (hhmm: string) => vi.setSystemTime(new Date(`2026-12-07T${hhmm}:00Z`));
      const settle = () => new Promise((r) => setTimeout(r, 20));

      at('18:00');
      await onVoiceStateUpdate(state(null), state('lounge'));
      await settle();
      at('18:30'); // lounge → Stage (audience)
      await onVoiceStateUpdate(state('lounge'), state('stage', ChannelType.GuildStageVoice));
      await settle();
      at('18:40'); // invited to speak
      await onVoiceStateUpdate(state('stage', ChannelType.GuildStageVoice), state('stage', ChannelType.GuildStageVoice, false));
      at('18:55'); // back to the audience
      await onVoiceStateUpdate(state('stage', ChannelType.GuildStageVoice, false), state('stage', ChannelType.GuildStageVoice));
      at('19:10'); // AFK channel = leaving
      await onVoiceStateUpdate(state('stage', ChannelType.GuildStageVoice), state('afk'));
      at('19:20'); // a short visit (< 1 min) is not kept
      await onVoiceStateUpdate(state(null), state('lounge'));
      await settle();
      at('19:20');
      await flushVoiceSessions();

      const rows = await prisma.voiceSession.findMany({ orderBy: { startedAt: 'asc' } });
      expect(
        rows.map((r) => [
          r.channelId,
          r.kind,
          r.startedAt.toISOString().slice(11, 16),
          r.endedAt.toISOString().slice(11, 16),
          r.minutes,
          r.speakingMinutes,
          r.open,
        ]),
      ).toEqual([
        ['lounge', 'VOICE', '18:00', '18:30', 30, 0, false],
        ['stage', 'STAGE', '18:30', '19:10', 40, 15, false],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('labels invites', () => {
    t.cfg.stats.inviteLabels = { abc: 'Telegram' };
    expect(inviteLabel('abc')).toBe('Telegram');
    expect(inviteLabel('zzz')).toBe('discord.gg/zzz');
    expect(inviteLabel(null)).toBe('Unknown');
  });

  it('weekly report is due once, on the configured day and hour', () => {
    const monday10 = new Date('2026-12-07T10:05:00Z');
    expect(weeklyReportDue(monday10, null)).toBe(true);
    expect(weeklyReportDue(monday10, '2026-W50')).toBe(false); // already posted this week
    expect(weeklyReportDue(new Date('2026-12-07T09:59:00Z'), null)).toBe(false);
    expect(weeklyReportDue(new Date('2026-12-08T10:05:00Z'), null)).toBe(false);
  });
});
