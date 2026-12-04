/** Discord embeds for the stats reports (numbers come from report.ts). */
import { EmbedBuilder } from 'discord.js';
import { game } from '../config/game.js';
import { discordTime } from '../util/time.js';
import { change, type Rate, type SessionRow, type StageEventStats, type TimePattern } from './metrics.js';
import { TOP_METRIC_LABEL, type CommunityReport, type MemberReport, type TopMetric } from './report.js';

const RED = 0xec001f;
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const pctOf = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–');
const minutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`);

export function formatRate(r: Rate): string {
  return r.rate === null ? '– *(no one to measure yet)*' : `**${Math.round(r.rate * 100)}%** (${r.retained}/${r.cohort})`;
}

export function formatChange(current: number, previous: number): string {
  const c = change(current, previous);
  if (c === null) return current > 0 ? ' · *new*' : '';
  const p = Math.round(c * 100);
  return p === 0 ? ' · =' : ` · ${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%`;
}

export const shortDate = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
const SPARK = '▁▂▃▄▅▆▇█';

/** "Mon ███████░░░ 120" lines. */
export function weekdayBars(map: Map<string, number>, unit = ''): string {
  const max = Math.max(0, ...map.values());
  if (max === 0) return '–';
  return DAYS.map((d) => {
    const v = map.get(d) ?? 0;
    const n = Math.round((v / max) * 10);
    return `\`${d.slice(0, 3)} ${'█'.repeat(n)}${'░'.repeat(10 - n)}\` ${num(v)}${unit}`;
  }).join('\n');
}

/** 24 small bars, one per hour, plus the busiest hours. */
export function hourSpark(values: number[]): string {
  const max = Math.max(0, ...values);
  if (max === 0) return '–';
  const bars = values.map((v) => (v === 0 ? '·' : SPARK[Math.min(7, Math.floor((v / max) * 7.999))])).join('');
  const top = values
    .map((v, h) => [h, v] as const)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([h]) => `${String(h).padStart(2, '0')}:00`);
  return `\`00 ${bars} 23\`\nBusiest: **${top.join(', ')}** (${game().timezone})`;
}

function patternFields(p: TimePattern, voice: boolean) {
  const fields = [
    { name: '📅 Busiest days (messages, reactions, commands)', value: weekdayBars(p.actionsByWeekday) },
    { name: '🕒 By hour (messages, reactions, commands)', value: hourSpark(p.actionsByHour) },
  ];
  if (voice && [...p.voiceByWeekday.values()].some((v) => v > 0)) {
    fields.push(
      { name: '📅 Voice + Stage by day (minutes)', value: weekdayBars(p.voiceByWeekday, 'm') },
      { name: '🕒 Voice + Stage by hour', value: hourSpark(p.voiceByHour) },
    );
  }
  return fields;
}

/** Reports cover whole days only: today's activity joins the totals once the day is over. */
export const todayNote = () => `Today is added to the totals after 00:00 ${game().timezone}.`;

const footer = (r: { trackingSince: string; staffExcluded: boolean; inviteTracking?: boolean }) =>
  [
    todayNote(),
    'Active = sent a message, reacted, used a command/game or joined voice/Stage. Members who only read can’t be seen.',
    r.staffExcluded ? 'Staff not counted.' : 'Staff included.',
    `Tracking since ${shortDate(r.trackingSince)}.`,
    r.inviteTracking === false ? 'Invite tracking off (bot needs Manage Server).' : '',
  ]
    .filter(Boolean)
    .join(' ');

/** Two embeds: overview (members, activity, retention) and when/where (time patterns, channels, voice, Stage). */
export function communityEmbeds(r: CommunityReport, title = `📊 Community stats · last ${r.days} days`): EmbedBuilder[] {
  const c = r.current.totals;
  const p = r.previous.totals;
  const net = r.joined - r.left;
  const range = `${shortDate(r.fromDay)} – ${shortDate(r.toDay)} (${game().timezone}) · changes vs the ${r.days} days before`;

  const overview = new EmbedBuilder()
    .setColor(RED)
    .setTitle(title)
    .setDescription(range)
    .addFields(
      {
        name: '👥 Members',
        value: [
          `**${num(r.members)}** in the server · **+${r.joined}** joined · **−${r.left}** left (net ${net >= 0 ? '+' : ''}${net})`,
          `Verified: **${r.verifiedJoiners}/${r.joined}** new members (${pctOf(r.verifiedJoiners, r.joined)})`,
        ].join('\n'),
      },
      {
        name: '📈 Activity',
        value: [
          `Active members: **${num(r.current.activeMembers)}** (${pctOf(r.current.activeMembers, r.members)} of members)${formatChange(r.current.activeMembers, r.previous.activeMembers)}`,
          `Daily active (average): **${r.current.avgDailyActive.toFixed(1)}**${formatChange(r.current.avgDailyActive, r.previous.avgDailyActive)}`,
          `Monthly active: **${num(r.monthlyActive)}** · stickiness ${pctOf(r.current.avgDailyActive, r.monthlyActive)} (daily ÷ monthly)`,
          `Quiet 30+ days: **${num(r.quietMembers)}** (${pctOf(r.quietMembers, r.members)})`,
        ].join('\n'),
      },
      {
        name: '💬 What people did',
        value: [
          `Messages **${num(c.messages)}**${formatChange(c.messages, p.messages)}`,
          `Reactions **${num(c.reactionsGiven)}**${formatChange(c.reactionsGiven, p.reactionsGiven)}`,
          `Commands & games **${num(c.commands)}**${formatChange(c.commands, p.commands)}`,
          `🔊 Voice **${minutes(c.voiceMinutes)}** in ${c.voiceSessions} sessions${formatChange(c.voiceMinutes, p.voiceMinutes)}`,
          `🎙️ Stage **${minutes(c.stageMinutes)}** (${minutes(c.stageSpeakingMinutes)} speaking, ${minutes(c.stageMinutes - c.stageSpeakingMinutes)} listening)${formatChange(c.stageMinutes, p.stageMinutes)}`,
        ].join('\n'),
      },
      {
        name: '🔁 Retention',
        value: [
          `**7-day:** ${formatRate(r.week)} · joined 14–20 days ago, active again on days 7–13`,
          `**7-day, last 4 weeks:** ${formatRate(r.week4)} · joined 14–41 days ago`,
          `**Next day:** ${formatRate(r.nextDay)} · joined 2–8 days ago`,
          `**30-day:** ${formatRate(r.month)} · joined 37–43 days ago, active on days 30–36`,
          `**First steps:** ${formatRate(r.activation)} of this period's new members did something`,
        ].join('\n'),
      },
    );
  if (r.byInvite.length) {
    overview.addFields({
      name: '🔗 7-day retention by invite (joined 14–41 days ago)',
      value: r.byInvite.map((g) => `${g.label}: ${formatRate(g.rate)}`).join('\n'),
    });
  }
  overview.setFooter({ text: footer(r) });

  const s = r.current;
  const whenWhere = new EmbedBuilder()
    .setColor(RED)
    .setTitle('🕒 When and where')
    .addFields(...patternFields(r.pattern, true));
  const topChannels = [...s.perChannel.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (topChannels.length) {
    whenWhere.addFields({
      name: '📣 Busiest channels (messages)',
      value: topChannels.map(([id, n], i) => `${i + 1}. <#${id}> · ${num(n)}`).join('\n'),
    });
  }
  const topVoice = [...s.perVoiceChannel.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (topVoice.length) {
    whenWhere.addFields({
      name: '🔊 Busiest voice & Stage channels',
      value: topVoice.map(([id, m], i) => `${i + 1}. <#${id}> · ${minutes(m)}`).join('\n'),
    });
  }
  const topMembers = [...s.perMember.entries()]
    .map(([id, t]) => [id, t.messages + t.reactionsGiven + t.commands] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  if (topMembers.length) {
    whenWhere.addFields({
      name: '⭐ Most active members (messages + reactions + commands)',
      value: topMembers.map(([id, n], i) => `${i + 1}. <@${id}> · ${num(n)}`).join('\n'),
    });
  }
  if (r.stageEvents.length) {
    whenWhere.addFields({ name: '🎙️ Stage events', value: stageEventLines(r.stageEvents.slice(0, 4)).slice(0, 700) });
  }
  return [overview, whenWhere];
}

export function stageEventLines(events: StageEventStats[]): string {
  return events
    .map(
      (e) =>
        `**${e.event.topic}** · <#${e.event.channelId}> · ${discordTime(e.event.startedAt, 'f')} · ${minutes(e.durationMinutes)}${e.event.endedAt ? '' : ' *(live)*'}\n` +
        `  ${e.attendees} people · peak ${e.peak} at once · ${e.speakers} speakers · avg stay ${minutes(e.avgMinutes)}`,
    )
    .join('\n')
    .slice(0, 1024);
}

export function sessionLine(s: SessionRow, withMember: boolean): string {
  const icon = s.kind === 'STAGE' ? '🎙️' : '🔊';
  const speaking = s.kind === 'STAGE' && s.speakingMinutes > 0 ? ` (${minutes(s.speakingMinutes)} speaking)` : '';
  return `${icon} ${discordTime(s.startedAt, 'f')} → ${discordTime(s.endedAt, 't')} · **${minutes(s.minutes)}**${speaking} · <#${s.channelId}>${withMember ? ` · <@${s.memberId}>` : ''}`;
}

const CAME_BACK: Record<NonNullable<MemberReport['cameBack']>, string> = {
  yes: '✅ came back in their 2nd week (days 7–13)',
  no: '❌ did not come back in their 2nd week',
  pending: '⏳ 2nd week not over yet',
  untracked: '– joined before tracking started',
};

export function memberEmbed(r: MemberReport, name: string): EmbedBuilder {
  const t = r.totals;
  const e = new EmbedBuilder()
    .setColor(RED)
    .setTitle(`👤 ${name} · last ${r.days} days`)
    .setDescription(`<@${r.memberId}> · ${shortDate(r.fromDay)} – ${shortDate(r.toDay)} (${game().timezone})`)
    .addFields(
      {
        name: '🪪 Profile',
        value: [
          r.join
            ? `Joined ${discordTime(r.join.joinedAt, 'D')} via **${r.join.inviteLabel}**${r.joins > 1 ? ` (joined ${r.joins} times)` : ''}`
            : 'Join not recorded',
          r.join?.leftAt ? `Left ${discordTime(r.join.leftAt, 'f')}` : '',
          r.verifiedAt ? `Verified ${discordTime(r.verifiedAt, 'f')}` : 'Not verified',
          `Last active: ${r.lastActive ? `${discordTime(r.lastActive, 'f')} (${discordTime(r.lastActive, 'R')})` : 'never'}`,
          r.cameBack ? `Retention: ${CAME_BACK[r.cameBack]}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
      {
        name: '📈 Activity',
        value: [
          `Active days: **${t.activeDays}/${r.days}**`,
          `💬 Messages **${num(t.messages)}** · ❤️ reactions given **${num(t.reactionsGiven)}** · 🌟 received **${num(t.reactionsReceived)}**`,
          `🎮 Commands & games **${num(t.commands)}**`,
          `🔊 Voice **${minutes(t.voiceMinutes)}** (${t.voiceSessions} sessions)`,
          `🎙️ Stage **${minutes(t.stageMinutes)}** (${minutes(t.stageSpeakingMinutes)} speaking, ${minutes(t.stageMinutes - t.stageSpeakingMinutes)} listening, ${t.stageSessions} sessions)`,
        ].join('\n'),
      },
    );
  if (r.topChannels.length) {
    e.addFields({
      name: '📣 Where (messages + reactions + commands)',
      value: r.topChannels.map(([id, n]) => `<#${id}> · ${num(n)}`).join('\n'),
    });
  }
  e.addFields(...patternFields(r.pattern, true));
  if (r.recentSessions.length) {
    e.addFields({
      name: '🎧 Latest voice & Stage sessions',
      value: r.recentSessions
        .map((s) => sessionLine(s, false))
        .join('\n')
        .slice(0, 1024),
    });
  }
  return e.setFooter({ text: todayNote() }).setTimestamp(new Date());
}

export function topEmbed(metric: TopMetric, days: number, list: [string, number][]): EmbedBuilder {
  const asMinutes = metric === 'voice' || metric === 'stage';
  return new EmbedBuilder()
    .setColor(RED)
    .setTitle(`🏅 Top ${list.length || ''} · ${TOP_METRIC_LABEL[metric]} · last ${days} days`)
    .setDescription(
      list.length
        ? list.map(([id, v], i) => `${i + 1}. <@${id}> · **${asMinutes ? minutes(v) : num(v)}**`).join('\n')
        : 'Nothing recorded yet.',
    )
    .setFooter({ text: `${todayNote()} ${game().stats.excludeStaff ? 'Staff not counted.' : 'Staff included.'}` });
}

export function voiceLogEmbed(sessions: SessionRow[], days: number, memberId?: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(RED)
    .setTitle(`🎧 Voice & Stage sessions · last ${days} days`)
    .setDescription(
      [
        memberId ? `<@${memberId}>` : '',
        sessions.length ? sessions.map((s) => sessionLine(s, !memberId)).join('\n') : 'No sessions recorded.',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 4096),
    )
    .setFooter({ text: `Newest first, up to ${sessions.length || 20}. Use /stats-export for every session.` });
}

export function stageEventsEmbed(events: StageEventStats[], days: number): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(RED)
    .setTitle(`🎙️ Stage events · last ${days} days`)
    .setDescription(
      events.length
        ? events
            .map(
              (e) =>
                `**${e.event.topic}** · <#${e.event.channelId}>\n` +
                `${discordTime(e.event.startedAt, 'f')} → ${e.event.endedAt ? discordTime(e.event.endedAt, 't') : '*live*'} (${minutes(e.durationMinutes)})\n` +
                `👥 ${e.attendees} people · 📈 peak ${e.peak} at once · 🗣️ ${e.speakers} speakers · ⏱️ avg stay ${minutes(e.avgMinutes)}`,
            )
            .join('\n\n')
            .slice(0, 4096)
        : 'No Stage was started in this period.',
    )
    .setFooter({ text: 'A Stage event = from "Start Stage" until it ends. Staff included in attendance.' });
}
