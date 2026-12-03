import { AttachmentBuilder, EmbedBuilder, escapeMarkdown } from 'discord.js';
import { UserError, type Command, type CommandContext } from '../bot/commands.js';
import { isStaff } from '../bot/permissions.js';
import { channelMatches, resolveChannel } from '../bot/resolve.js';
import { card, SUITS, SUIT_NAME, SUIT_SYMBOL, cardIdsOfSuit } from '../cards/deck.js';
import { currentSeason, ownedCards } from '../cards/service.js';
import { game } from '../config/game.js';
import { bestHands } from '../poker/evaluator.js';
import { renderCollection } from '../render/collectionImage.js';

/** Collection and leaderboard commands only work in the cards channel (Team and moderators: anywhere). */
export function assertCardsChannel(ctx: CommandContext): void {
  const ref = game().channels.cards;
  const target = resolveChannel(ctx.guild, ref);
  if (!target || isStaff(ctx.member)) return;
  const id = ctx.channel.isThread() ? (ctx.channel.parentId ?? ctx.channel.id) : ctx.channel.id;
  if (!channelMatches(ctx.guild, id, ref)) throw new UserError(`Use this command in ${target}.`);
}

const MEDALS = ['🥇', '🥈', '🥉'];

export const cardsCommand: Command = {
  name: 'cards',
  description: 'Show a card collection with the best poker hands',
  category: 'cards',
  options: [{ name: 'user', description: 'Whose collection (default: yours)', type: 'user' }],
  async run(ctx) {
    assertCardsChannel(ctx);
    const target = ctx.user('user') ?? ctx.member;
    if (target.user.bot) throw new UserError('Bots do not collect cards. 🤖');
    await ctx.defer();

    const owned = new Map((await ownedCards(target.id)).map((o) => [o.cardId, o.count]));
    const hands = bestHands(owned.keys(), 3);
    const season = await currentSeason();
    const png = await renderCollection({
      displayName: target.displayName,
      avatarUrl: target.displayAvatarURL({ extension: 'png', size: 128 }),
      seasonNumber: season.number,
      owned,
      topHands: hands,
    });

    const lines = [`**${owned.size}/52** cards · Season ${season.number}`];
    if (hands.length === 0) lines.push('Collect 5 different cards to form a poker hand.');
    hands.forEach((h, i) => lines.push(`${MEDALS[i]} **${h.label}** · ${h.cards.map((id) => card(id).label).join(' ')}`));

    await ctx.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xf2c14e)
          .setTitle(`🃏 ${escapeMarkdown(target.displayName)}'s collection`)
          .setDescription(lines.join('\n'))
          .setImage('attachment://collection.png'),
      ],
      files: [new AttachmentBuilder(png, { name: 'collection.png' })],
    });
  },
};

export const cardListCommand: Command = {
  name: 'card-list',
  description: 'The numbers of the 52 cards (used by !give-card). Only you see it',
  category: 'cards',
  async run(ctx) {
    const embed = new EmbedBuilder()
      .setColor(0xf2c14e)
      .setTitle('🃏 The 52 cards')
      .setDescription('Moderators can use the number or the short name: `!give-card @user 34` or `!give-card @user 8d`.');
    for (const suit of SUITS) {
      embed.addFields({
        name: `${SUIT_SYMBOL[suit]} ${SUIT_NAME[suit]}`,
        value: cardIdsOfSuit(suit)
          .map((id) => `\`${String(id).padStart(2, ' ')}\` ${card(id).label}`)
          .join('  '),
      });
    }
    await ctx.reply({ embeds: [embed] }, { private: true });
  },
};
