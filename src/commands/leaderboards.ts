import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { staffMemberIds } from '../bot/permissions.js';
import { UserError, type Command } from '../bot/commands.js';
import { currentSeason } from '../cards/service.js';
import { game } from '../config/game.js';
import { balances } from '../economy/ledger.js';
import { playsLeft } from '../games/service.js';
import {
  ALL_TIME_SORTS,
  allTimeLeaderboard,
  hallOfFame,
  memberProfile,
  seasonLeaderboard,
  type AllTimeSort,
} from '../seasons/service.js';
import { discordDateTimeSeconds } from '../util/time.js';
import { assertCardsChannel } from './cards.js';

const INDENT = String.fromCharCode(0x2003, 0x2003); // two em spaces
const rank = (i: number) => ['🥇', '🥈', '🥉'][i] ?? `\`${String(i + 1).padStart(2, ' ')}.\``;
const name = (s: string) => escapeMarkdown(s);

export const cardsTableCommand: Command = {
  name: 'cards-table',
  aliases: ['leaderboard', 'top'],
  description: 'Season leaderboard: best poker hand, then number of cards',
  category: 'leaderboards',
  async run(ctx) {
    assertCardsChannel(ctx);
    const cfg = game().leaderboard;
    const staff = await staffMemberIds(ctx.guild);
    const [rows, season] = await Promise.all([seasonLeaderboard(cfg.size, cfg.minUniqueCards, staff), currentSeason()]);
    const lines = rows.map(
      (r, i) =>
        `${rank(i)} **${name(r.displayName)}** · ${r.bestHandLabel} · ${r.uniqueCount}/52\n` +
        `${INDENT}⏱️ ${discordDateTimeSeconds(r.achievedAt)}`,
    );
    await ctx.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xf2c14e)
          .setTitle(`🏆 Card Leaderboard · Season ${season.number}`)
          .setDescription(
            lines.length ? lines.join('\n') : `Nobody has ${Math.max(cfg.minUniqueCards, 5)} cards yet. Go grab some drops! 🃏`,
          )
          .setFooter({
            text: `Ranked by best poker hand, then cards collected. Ties go to whoever got there first. Minimum ${Math.max(cfg.minUniqueCards, 5)} cards. Staff are not ranked. Times are in your time zone.`,
          }),
      ],
    });
  },
};

const SORT_LABEL: Record<AllTimeSort, string> = {
  cards: 'total cards received',
  variety: 'card variety (different cards ever owned)',
  interactions: 'community interactions',
};

export const cardsAllTimeCommand: Command = {
  name: 'cards-alltime',
  aliases: ['alltime'],
  description: 'All-time leaderboard (never reset): cards, variety or interactions',
  category: 'leaderboards',
  options: [{ name: 'sort', description: 'What to rank by (default: cards)', type: 'string', choices: ALL_TIME_SORTS }],
  async run(ctx) {
    assertCardsChannel(ctx);
    const sort = (ctx.str('sort') ?? 'cards') as AllTimeSort;
    const cfg = game().leaderboard;
    const rows = await allTimeLeaderboard(sort, cfg.size, cfg.minAllTimeCards, await staffMemberIds(ctx.guild));
    const b = (on: boolean, s: string) => (on ? `**${s}**` : s);
    const lines = rows.map(
      (r, i) =>
        `${rank(i)} **${name(r.displayName)}** · ${b(sort === 'cards', `🃏 ${r.totalCards}`)} · ${b(sort === 'variety', `🎴 ${r.variety}/52`)} · ${b(sort === 'interactions', `💬 ${r.interactions}`)}\n` +
        `${INDENT}⏱️ ${discordDateTimeSeconds(r.achievedAt)}`,
    );
    await ctx.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x9b59b6)
          .setTitle(`🌟 All-Time Leaderboard · ${SORT_LABEL[sort]}`)
          .setDescription(lines.length ? lines.join('\n') : 'No data yet.')
          .setFooter({
            text: `🃏 cards received (duplicates count) · 🎴 different cards ever owned · 💬 messages, reactions, drops, memes, suggestions, games. Never reset. Staff are not ranked. Try: ${game().prefix}cards-alltime variety`,
          }),
      ],
    });
  },
};

export const profileCommand: Command = {
  name: 'profile',
  description: 'Season and all-time stats of a member',
  category: 'leaderboards',
  options: [{ name: 'user', description: 'Whose profile (default: yours)', type: 'user' }],
  async run(ctx) {
    assertCardsChannel(ctx);
    const target = ctx.user('user') ?? ctx.member;
    if (target.user.bot) throw new UserError('Bots do not have a profile. 🤖');
    const [p, bal, left] = await Promise.all([memberProfile(target.id), balances(target.id), playsLeft(target.id)]);
    const g = game();
    const at = p.allTime;
    const embed = new EmbedBuilder()
      .setColor(0xf2c14e)
      .setAuthor({ name: target.displayName, iconURL: target.displayAvatarURL({ size: 64 }) })
      .setTitle('🎰 Player profile')
      .addFields(
        {
          name: `Season ${p.season.number}`,
          value: [
            `🃏 **${p.stats?.uniqueCount ?? 0}/52** cards (${p.stats?.totalCount ?? 0} with duplicates)`,
            `🏆 ${p.stats?.bestHandLabel ?? 'No hand yet (need 5 cards)'}`,
            p.stats?.uniqueCountAt ? `⏱️ Last new card ${discordDateTimeSeconds(p.stats.uniqueCountAt)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
        {
          name: 'All-time',
          value: at
            ? [
                `🃏 ${at.totalCardsReceived} cards received · 🎴 ${at.distinctCardsEver}/52 variety`,
                `💬 ${at.interactions} interactions: ${at.qualifyingMessages} messages, ${at.reactionsReceived} reactions received, ${at.reactionsGiven} given, ` +
                  `${at.dropsClaimed} drops, ${at.memesApproved} memes, ${at.suggestionsApproved} suggestions, ${at.gamesPlayed} games`,
              ].join('\n')
            : 'Nothing yet.',
        },
        {
          name: 'Progress to next card',
          value:
            `♥ ${bal.hearts ?? 0}/${g.hearts.pointsPerCard} · ♦ ${bal.diamonds ?? 0}/${g.diamonds.pointsPerCard} · ` +
            `♠ ${bal.spades ?? 0}/${g.spades.pointsPerCard} · 🎲 ${left}/${g.spades.playsPerDay} casino plays left today`,
        },
      );
    if (p.placements.length) {
      embed.addFields({
        name: 'Hall of Fame',
        value: p.placements
          .slice(0, 8)
          .map((s) => `Season ${s.season.number}: **#${s.rank}** · ${s.bestHandLabel} · ${s.uniqueCount}/52`)
          .join('\n'),
      });
    }
    await ctx.reply({ embeds: [embed] });
  },
};

export const hallOfFameCommand: Command = {
  name: 'hall-of-fame',
  aliases: ['hof'],
  description: 'Top players of past seasons',
  category: 'leaderboards',
  options: [{ name: 'season', description: 'Season number (default: latest seasons)', type: 'integer', min: 1 }],
  async run(ctx) {
    assertCardsChannel(ctx);
    const n = ctx.int('season');
    const seasons = await hallOfFame(n);
    const embed = new EmbedBuilder().setColor(0xf2c14e).setTitle(n ? `🏛️ Hall of Fame · Season ${n}` : '🏛️ Hall of Fame');
    if (seasons.length === 0) {
      embed.setDescription(
        n ? `Season ${n} has no Hall of Fame (it is still running or does not exist).` : 'No season has ended yet.',
      );
    }
    for (const s of seasons) {
      const lines = s.snapshots.map(
        (r) => `${rank(r.rank - 1)} **${name(r.displayName)}** · ${r.bestHandLabel} · ${r.uniqueCount}/52`,
      );
      const ended = s.endedAt ? ` (ended ${discordDateTimeSeconds(s.endedAt)})` : ' (in progress)';
      if (n) embed.setDescription(`${ended.trim()}\n\n${lines.join('\n') || 'No qualifying players.'}`);
      else embed.addFields({ name: `Season ${s.number}${ended}`, value: lines.join('\n') || 'No qualifying players.' });
    }
    await ctx.reply({ embeds: [embed] });
  },
};
