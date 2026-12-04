/**
 * Community stats commands. Staff only (Moderator, Team, Founder, Community Manager, admins).
 * /slash answers are only visible to the staff member who asked. !prefix versions only work in staff
 * channels (mod-log, team-chat, the weekly report channel), so numbers never land in a public channel.
 */
import { AttachmentBuilder, embedLength, type EmbedBuilder } from 'discord.js';
import { UserError, type Command, type CommandContext } from '../bot/commands.js';
import { modLog } from '../bot/modlog.js';
import { channelInList, resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { communityEmbeds, memberEmbed, stageEventsEmbed, todayNote, topEmbed, voiceLogEmbed } from '../stats/embeds.js';
import { buildStatsCsv } from '../stats/export.js';
import {
  buildCommunityReport,
  buildMemberReport,
  buildTopList,
  stageEvents,
  TOP_METRICS,
  voiceLog,
  type TopMetric,
} from '../stats/report.js';

const staffChannels = () => {
  const cfg = game();
  return [cfg.channels.modLog, cfg.channels.teamChat, cfg.stats.weeklyReport.channel].filter(Boolean);
};

/** !prefix stats only in staff channels; /slash answers are private anyway. */
function checkWhere(ctx: CommandContext): void {
  if (!game().stats.enabled) throw new UserError('Community stats are switched off (game.yml `stats.enabled`).');
  if (ctx.isSlash) return;
  const ch = ctx.channel;
  const id = (ch.isThread() ? ch.parentId : null) ?? ch.id;
  if (!channelInList(ctx.guild, id, staffChannels())) {
    const where = staffChannels()
      .map((r) => resolveTextChannel(ctx.guild, r)?.toString())
      .filter(Boolean)
      .join(' or ');
    throw new UserError(
      `Stats are staff-only: use this in ${where || 'a staff channel'}, or use the /slash command (only you see it).`,
    );
  }
}

const daysOption = (def: number) => ({
  name: 'days',
  description: `How many days back (default ${def})`,
  type: 'integer' as const,
  min: 1,
  max: 365,
});

/** Sends embeds, split over several messages if they are too long for one. */
async function replyEmbeds(ctx: CommandContext, embeds: EmbedBuilder[]): Promise<void> {
  const groups: EmbedBuilder[][] = [[]];
  let size = 0;
  for (const e of embeds) {
    const len = embedLength(e.data);
    if (size + len > 5800 && groups.at(-1)!.length) {
      groups.push([]);
      size = 0;
    }
    groups.at(-1)!.push(e);
    size += len;
  }
  for (const g of groups) await ctx.reply({ embeds: g }, { ephemeral: true });
}

export const communityStatsCommand: Command = {
  name: 'community-stats',
  aliases: ['cstats'],
  description: 'Community numbers: members, activity, retention, voice/Stage, busiest times',
  category: 'stats',
  access: 'staff',
  options: [daysOption(7)],
  async run(ctx) {
    checkWhere(ctx);
    await ctx.defer(true);
    const report = await buildCommunityReport(ctx.guild, ctx.int('days') ?? 7);
    await replyEmbeds(ctx, communityEmbeds(report));
  },
};

export const memberStatsCommand: Command = {
  name: 'member-stats',
  aliases: ['mstats'],
  description: "One member's activity: messages, reactions, voice/Stage sessions with times, retention",
  usage: '!member-stats <@user> [days]',
  category: 'stats',
  access: 'staff',
  options: [{ name: 'user', description: 'Member', type: 'user', required: true }, daysOption(30)],
  async run(ctx) {
    checkWhere(ctx);
    const target = ctx.user('user');
    if (!target) throw new UserError('Tell me which member.');
    if (target.user.bot) throw new UserError('Bots are not tracked.');
    await ctx.defer(true);
    const report = await buildMemberReport(target.id, ctx.int('days') ?? 30);
    await replyEmbeds(ctx, [memberEmbed(report, target.displayName)]);
  },
};

export const topActiveCommand: Command = {
  name: 'top-active',
  description: 'Top 10 members for one kind of activity',
  usage: `!top-active <${TOP_METRICS.join('|')}> [days]`,
  category: 'stats',
  access: 'staff',
  options: [
    { name: 'type', description: 'What to rank by', type: 'string', required: true, choices: TOP_METRICS },
    daysOption(7),
  ],
  async run(ctx) {
    checkWhere(ctx);
    const metric = ctx.str('type') as TopMetric;
    const days = ctx.int('days') ?? 7;
    await ctx.defer(true);
    await replyEmbeds(ctx, [topEmbed(metric, days, await buildTopList(ctx.guild, metric, days))]);
  },
};

export const voiceLogCommand: Command = {
  name: 'voice-log',
  description: 'Latest voice and Stage sessions with date, time and length',
  usage: '!voice-log [days] [@user]',
  category: 'stats',
  access: 'staff',
  options: [daysOption(7), { name: 'user', description: 'Only this member', type: 'user' }],
  async run(ctx) {
    checkWhere(ctx);
    const days = ctx.int('days') ?? 7;
    const target = ctx.user('user');
    await ctx.defer(true);
    await replyEmbeds(ctx, [voiceLogEmbed(await voiceLog(days, target?.id), days, target?.id)]);
  },
};

export const stageEventsCommand: Command = {
  name: 'stage-events',
  description: 'Stage events: when, how long, how many people, peak, speakers',
  category: 'stats',
  access: 'staff',
  options: [daysOption(30)],
  async run(ctx) {
    checkWhere(ctx);
    const days = ctx.int('days') ?? 30;
    await ctx.defer(true);
    await replyEmbeds(ctx, [stageEventsEmbed(await stageEvents(days), days)]);
  },
};

export const statsExportCommand: Command = {
  name: 'stats-export',
  description: 'Download the stats as CSV files (per member, voice sessions, hourly activity, Stage events)',
  category: 'stats',
  access: 'staff',
  options: [
    daysOption(30),
    {
      name: 'separator',
      description: 'comma (default) or semicolon (Excel in PT/ES/FR/DE)',
      type: 'string',
      choices: ['comma', 'semicolon'],
    },
  ],
  async run(ctx) {
    checkWhere(ctx);
    const days = ctx.int('days') ?? 30;
    await ctx.defer(true);
    const sep = ctx.str('separator') === 'semicolon' ? ';' : ',';
    const f = await buildStatsCsv(ctx.guild, days, sep);
    const date = new Date().toISOString().slice(0, 10);
    const file = (text: string, name: string) =>
      new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `${name}-${date}.csv` });
    await ctx.reply(
      {
        content: [
          `📤 Community stats, last **${days}** days. Keep these files in staff channels (they list member activity).`,
          `• ${todayNote()}`,
          `• members: ${f.counts.members} rows · voice-sessions: ${f.counts.sessions} · activity-hourly: ${f.counts.hourly} · stage-events: ${f.counts.stageEvents}`,
        ].join('\n'),
        files: [
          file(f.members, 'members'),
          file(f.sessions, 'voice-sessions'),
          file(f.hourly, 'activity-hourly'),
          file(f.stageEvents, 'stage-events'),
        ],
      },
      { ephemeral: true },
    );
    await modLog(ctx.guild, `📤 ${ctx.member} exported the community stats (last ${days} days).`, 0xfee75c);
  },
};

export const STATS_COMMANDS: Command[] = [
  communityStatsCommand,
  memberStatsCommand,
  topActiveCommand,
  voiceLogCommand,
  stageEventsCommand,
  statsExportCommand,
];
