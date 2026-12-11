import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
  MessageFlags,
} from 'discord.js';
import { onComponent, UserError, type Command } from '../bot/commands.js';
import { modLog } from '../bot/modlog.js';
import { isAdmin, isModerator, staffMemberIds } from '../bot/permissions.js';
import { channelMatches, identity, resolveTextChannel } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { ALL_CARD_IDS, card, parseCardRef } from '../cards/deck.js';
import { spawnDrop } from '../cards/drops.js';
import { grantCard } from '../cards/service.js';
import { game } from '../config/game.js';
import { refreshPinnedRules } from '../cards/rulesPanel.js';
import { POSTED_TEXTS, TEXT_VERSIONS, postText, type PostedTextName, type TextVersion } from '../setup/postedTexts.js';
import { getRulesTemplate, resetRulesText, setRulesText } from '../economy/rulesText.js';
import { heartsDailyStats } from '../economy/stats.js';
import { buildPlayersCsv } from '../export/csv.js';
import { resetMember, resetPreview, resetSeason } from '../seasons/service.js';
import { setupServer } from '../setup/serverSetup.js';
import { pick } from '../util/random.js';

export const giveCardCommand: Command = {
  name: 'give-card',
  description: 'Give a random or specific card to a member',
  usage: '!give-card <@user> [number 1-52 | short name like 8d, Q♥]',
  category: 'moderation',
  access: 'moderator',
  options: [
    { name: 'user', description: 'Who receives the card', type: 'user', required: true },
    { name: 'card', description: 'Card number 1–52 or short name (8d, Q♥). Empty = random', type: 'string' },
  ],
  async run(ctx) {
    const target = ctx.user('user');
    if (!target) throw new UserError('Tell me who gets the card.');
    if (target.user.bot) throw new UserError('Bots cannot collect cards.');
    const ref = ctx.str('card');
    const cardId = ref ? parseCardRef(ref) : pick(ALL_CARD_IDS);
    if (cardId === null)
      throw new UserError(
        `I don't know the card **${ref}**. Use a number 1–52 or a name like \`8d\` / \`Q♥\` (see \`!card-list\`).`,
      );

    const grant = await grantCard({ member: identity(target), cardId, source: 'MOD_GIVE', byModId: ctx.member.id });
    await announceGrants(ctx.channel, target, [grant], `a gift from ${ctx.member} 🎁`);
    if (ctx.isSlash) await ctx.reply(`Gave **${grant.card.label}** to ${target}.`, { ephemeral: true });
    await modLog(ctx.guild, `🎁 ${ctx.member} gave **${grant.card.label}** (#${cardId}) to ${target}.`);
  },
};

export const dropCardCommand: Command = {
  name: 'drop-card',
  description: 'Drop a card in this channel: the first to react gets it',
  category: 'moderation',
  access: 'moderator',
  options: [{ name: 'card', description: 'Specific card (number or name). Empty = random', type: 'string' }],
  async run(ctx) {
    const ref = ctx.str('card');
    const cardId = ref ? parseCardRef(ref) : undefined;
    if (cardId === null) throw new UserError(`I don't know the card **${ref}**.`);
    await spawnDrop(ctx.channel, { spawnedBy: 'MOD', byId: ctx.member.id, cardId });
    if (ctx.isSlash) await ctx.reply('🃏 Card dropped!', { ephemeral: true });
    else await ctx.message?.delete().catch(() => undefined);
    await modLog(ctx.guild, `🃏 ${ctx.member} dropped a card in ${ctx.channel}${cardId ? ` (${card(cardId).label})` : ''}.`);
  },
};

export const exportPlayersCommand: Command = {
  name: 'export-players',
  description: 'Download the CSV of registered players (username ↔ email)',
  category: 'moderation',
  access: 'moderator',
  options: [
    {
      name: 'separator',
      description: 'comma (default) or semicolon (Excel in PT/ES/FR/DE)',
      type: 'string',
      choices: ['comma', 'semicolon'],
    },
  ],
  async run(ctx) {
    const modLogRef = game().channels.modLog;
    if (!ctx.isSlash && !channelMatches(ctx.guild, ctx.channel.id, modLogRef)) {
      const ch = resolveTextChannel(ctx.guild, modLogRef);
      throw new UserError(`For privacy, use this in ${ch ?? '#mod-log'} or use \`/export-players\` (only you see the file).`);
    }
    await ctx.defer(true);
    const sep = ctx.str('separator') === 'semicolon' ? ';' : ',';
    const { csv, count } = await buildPlayersCsv(sep);
    const fileName = `players-${new Date().toISOString().slice(0, 10)}.csv`;
    await ctx.reply(
      {
        content: `📤 **${count}** registered player${count === 1 ? '' : 's'}. Keep this file private (personal data).`,
        files: [new AttachmentBuilder(Buffer.from(csv, 'utf8'), { name: fileName })],
      },
      { ephemeral: true },
    );
    await modLog(ctx.guild, `📤 ${ctx.member} exported the players list (${count} rows).`, 0xfee75c);
  },
};

export const resetCardsCommand: Command = {
  name: 'reset-cards',
  description: "Reset EVERYONE's cards and start a new season (or one member's)",
  category: 'moderation',
  access: 'moderator',
  options: [{ name: 'user', description: 'Only reset this member (no new season)', type: 'user' }],
  async run(ctx) {
    if (game().reset.adminOnly && !isAdmin(ctx.member)) throw new UserError('Only server administrators can reset cards.');
    const target = ctx.user('user');
    const preview = await resetPreview(target?.id);
    const expires = Date.now() + 60_000;
    const scope = target ? target.id : 'all';
    const embed = new EmbedBuilder()
      .setColor(0xed4245)
      .setTitle(
        target
          ? `⚠️ Reset ${escapeMarkdown(target.displayName)}'s cards?`
          : `⚠️ Reset ALL cards and end Season ${preview.seasonNumber}?`,
      )
      .setDescription(
        [
          target
            ? `This removes **${preview.cards}** card(s) from ${target}'s season collection.`
            : `This removes **${preview.cards}** cards from **${preview.members}** members and starts **Season ${preview.seasonNumber + 1}**.\nThe current top ${game().leaderboard.size} is saved to the Hall of Fame first.`,
          '',
          '✅ Kept: members, emails, all-time stats and the card history.',
          `Only ${ctx.member} can confirm. Expires in 60 seconds.`,
        ].join('\n'),
      );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`reset:confirm:${ctx.member.id}:${scope}:${expires}`)
        .setLabel('Confirm reset')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`reset:cancel:${ctx.member.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );
    await ctx.reply({ embeds: [embed], components: [row] });
  },
};

export const economyStatsCommand: Command = {
  name: 'economy-stats',
  description: 'Hearts activity numbers to tune game.yml (median, p90)',
  category: 'moderation',
  access: 'moderator',
  options: [{ name: 'days', description: 'Look-back window (default 14)', type: 'integer', min: 1, max: 90 }],
  async run(ctx) {
    const s = await heartsDailyStats(ctx.int('days') ?? 14);
    const g = game();
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`📈 Economy stats · last ${s.days} days`)
      .setDescription(
        [
          `**♥ Hearts** (points per active member per day, ${s.samples} member-days, ${s.members} members)`,
          `Median **${s.median.toFixed(1)}** · p90 **${s.p90.toFixed(1)}** · mean ${s.mean.toFixed(1)}`,
          `Current \`pointsPerCard\` = **${s.pointsPerCard}** → a median member finishes the ♥ suit in ~**${s.daysToFullSuitMedian ?? '∞'}** days`,
          `Suggested \`pointsPerCard\` ≈ **${s.suggestedPointsPerCard}** (≈ 1 heart per active day)`,
          '',
          '**Formulas**',
          '• days to finish a suit ≈ 13 × pointsPerCard ÷ points per day (missing cards come first)',
          '• fully random rewards would need ≈ 41 cards for a suit (13 × H₁₃), so suit rewards prefer missing cards',
          `• ♦ ${g.diamonds.pointsPerCard} approvals per card → ~${13 * g.diamonds.pointsPerCard} approved memes for the suit`,
          `• ♠ ~0.5 pts per play × ${g.spades.playsPerDay} plays ≈ ${(0.5 * g.spades.playsPerDay).toFixed(1)} pts/day → 1 spade every ~${(g.spades.pointsPerCard / (0.5 * g.spades.playsPerDay)).toFixed(1)} days`,
        ].join('\n'),
      );
    await ctx.reply({ embeds: [embed] }, { ephemeral: true });
  },
};

export const cardsRulesEditCommand: Command = {
  name: 'cards-rules-edit',
  description: 'Customize the !cards-rules message (placeholders like {hearts.pointsPerCard} work)',
  usage: '/cards-rules-edit  (opens an editor) or !cards-rules-edit <new text>',
  category: 'moderation',
  access: 'moderator',
  options: [{ name: 'text', description: 'New text (leave empty on /slash to open the editor)', type: 'text' }],
  async run(ctx) {
    const text = ctx.str('text');
    if (!text) {
      if (!ctx.isSlash) throw new UserError('Usage: `!cards-rules-edit <new text>` or `/cards-rules-edit` to open the editor.');
      const current = await getRulesTemplate();
      await ctx.interaction!.showModal(
        new ModalBuilder()
          .setCustomId('rules:save')
          .setTitle('Edit !cards-rules')
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('text')
                .setLabel('Rules text (Markdown + {placeholders})')
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(4000)
                .setRequired(true)
                .setValue(current.text.slice(0, 4000)),
            ),
          ),
      );
      return;
    }
    await setRulesText(text);
    await refreshPinnedRules(ctx.guild);
    await ctx.reply(
      '✅ `!cards-rules` text updated (also the pinned copy in the cards channel). Use `!cards-rules-reset` to go back to the default.',
      { ephemeral: true },
    );
    await modLog(ctx.guild, `✏️ ${ctx.member} edited the cards rules text.`);
  },
};

export const cardsRulesResetCommand: Command = {
  name: 'cards-rules-reset',
  description: 'Restore the default !cards-rules text',
  category: 'moderation',
  access: 'moderator',
  async run(ctx) {
    await resetRulesText();
    await refreshPinnedRules(ctx.guild);
    await ctx.reply('✅ `!cards-rules` is back to the default text (config/cards-rules.md), pinned copy included.', {
      ephemeral: true,
    });
    await modLog(ctx.guild, `↩️ ${ctx.member} reset the cards rules text to default.`);
  },
};

export const setupServerCommand: Command = {
  name: 'setup-server',
  description: 'Create roles/channels, lock channels until verified, post panels',
  category: 'moderation',
  access: 'admin',
  options: [
    {
      name: 'lock',
      description: 'Hide all channels from unverified members (default yes)',
      type: 'string',
      choices: ['yes', 'no'],
    },
  ],
  async run(ctx) {
    await ctx.defer(true);
    const report = await setupServer(ctx.guild, { lock: (ctx.str('lock') ?? 'yes') === 'yes' });
    await ctx.reply(
      {
        embeds: [
          new EmbedBuilder().setColor(0x57f287).setTitle('🛠️ Server setup').setDescription(report.join('\n').slice(0, 4000)),
        ],
      },
      { ephemeral: true },
    );
    await modLog(ctx.guild, `🛠️ ${ctx.member} ran the server setup.`);
  },
};

export const postTextCommand: Command = {
  name: 'post-text',
  description: 'Post (or update) a team text from config/texts in its channel, e.g. the welcome message',
  category: 'moderation',
  access: 'admin',
  options: [
    { name: 'name', description: 'Which text', type: 'string', required: true, choices: POSTED_TEXTS },
    {
      name: 'version',
      description: 'bot-on = full server (default) · bot-off = for when the bot is not running',
      type: 'string',
      choices: TEXT_VERSIONS,
    },
  ],
  async run(ctx) {
    await ctx.defer(true);
    const name = ctx.str('name') as PostedTextName;
    const version = (ctx.str('version') ?? 'bot-on') as TextVersion;
    let result: string;
    try {
      result = await postText(ctx.guild, name, version);
    } catch (err) {
      throw new UserError((err as Error).message);
    }
    await ctx.reply(`✅ ${result}`, { ephemeral: true });
    await modLog(ctx.guild, `📝 ${ctx.member} posted the ${version} ${name} text.`);
  },
};

export function registerModerationComponents(): void {
  onComponent('reset', async (interaction, [action, modId, scope, expires]) => {
    if (!interaction.isButton()) return;
    if (interaction.user.id !== modId) throw new UserError('Only the moderator who started the reset can use these buttons.');
    if (action === 'cancel') {
      await interaction.update({ content: '❎ Reset cancelled.', embeds: [], components: [] });
      return;
    }
    if (Date.now() > Number(expires)) {
      await interaction.update({ content: '⌛ This confirmation expired. Run the command again.', embeds: [], components: [] });
      return;
    }
    if (!isModerator(interaction.member) || (game().reset.adminOnly && !isAdmin(interaction.member))) {
      throw new UserError('You no longer have permission to reset cards.');
    }
    await interaction.deferUpdate();

    if (scope && scope !== 'all') {
      const { cardsRemoved } = await resetMember(scope);
      await interaction.editReply({
        content: `🧹 Reset <@${scope}>: **${cardsRemoved}** card(s) removed.`,
        embeds: [],
        components: [],
      });
      await modLog(
        interaction.guild,
        `🧹 ${interaction.member} reset <@${scope}>'s season cards (${cardsRemoved} removed).`,
        0xed4245,
      );
      return;
    }

    const lb = game().leaderboard;
    const summary = await resetSeason(interaction.user.id, lb.size, lb.minUniqueCards, await staffMemberIds(interaction.guild));
    await interaction.editReply({
      content: `🔄 **Season ${summary.closedSeason} ended.** ${summary.cardsRemoved} cards removed from ${summary.membersAffected} members. **Season ${summary.newSeason}** starts now!`,
      embeds: [],
      components: [],
    });
    await modLog(
      interaction.guild,
      `🔄 ${interaction.member} reset all cards: Season ${summary.closedSeason} → ${summary.newSeason}.`,
      0xed4245,
    );

    const hof = resolveTextChannel(interaction.guild, game().channels.hallOfFame);
    if (hof) {
      const lines = summary.snapshot.map(
        (r, i) =>
          `${['🥇', '🥈', '🥉'][i] ?? `\`${i + 1}.\``} **${escapeMarkdown(r.displayName)}** · ${r.bestHandLabel} · ${r.uniqueCount}/52`,
      );
      await hof
        .send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xf2c14e)
              .setTitle(`🏛️ Season ${summary.closedSeason} · Final standings`)
              .setDescription(lines.join('\n') || 'No qualifying players this season.')
              .setFooter({ text: `Season ${summary.newSeason} has started. Good luck!` }),
          ],
          allowedMentions: { parse: [] },
        })
        .catch(() => undefined);
    }
  });

  onComponent('rules', async (interaction, [action]) => {
    if (action !== 'save' || !interaction.isModalSubmit()) return;
    if (!isModerator(interaction.member)) throw new UserError('Only moderators can edit the rules.');
    await setRulesText(interaction.fields.getTextInputValue('text'));
    await refreshPinnedRules(interaction.guild);
    await interaction.reply({
      content: '✅ `!cards-rules` text updated (also the pinned copy in the cards channel).',
      flags: MessageFlags.Ephemeral,
    });
    await modLog(interaction.guild, `✏️ ${interaction.member} edited the cards rules text.`);
  });
}
