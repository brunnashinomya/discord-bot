import { EmbedBuilder } from 'discord.js';
import { usageOf, type Command } from '../bot/commands.js';
import { isAdmin, isModerator, isStaff } from '../bot/permissions.js';
import { chunkText, getRulesText } from '../economy/rulesText.js';

/** Only you see the rules; Team and moderators can choose to show them to the whole channel. */
export const cardsRulesCommand: Command = {
  name: 'cards-rules',
  aliases: ['rules-cards', 'how'],
  description: 'How to earn new cards (only you see it)',
  category: 'info',
  options: [
    {
      name: 'show',
      description: 'Team and moderators: show the rules to everyone here (default: only you)',
      type: 'string',
      choices: ['me', 'everyone'],
    },
  ],
  async run(ctx) {
    const text = await getRulesText();
    const embeds = chunkText(text).map((chunk) => new EmbedBuilder().setColor(0xf2c14e).setDescription(chunk));
    const toEveryone = ctx.str('show') === 'everyone' && isStaff(ctx.member);
    await ctx.reply({ embeds }, toEveryone ? undefined : { private: true });
  },
};

const CATEGORY_TITLE: Record<Command['category'], string> = {
  cards: '🃏 Cards',
  leaderboards: '🏆 Leaderboards',
  player: '📝 Player',
  casino: '🎰 Arcade · "play money" (♠ spades)',
  info: 'ℹ️ Info',
  moderation: '🛡️ Moderators',
  stats: '📊 Community stats (staff)',
};

/** Built lazily to avoid an import cycle with the command index. */
export function makeHelpCommand(all: () => Command[]): Command {
  return {
    name: 'help',
    aliases: ['commands'],
    description: 'List the bot commands',
    category: 'info',
    async run(ctx) {
      const mod = isModerator(ctx.member);
      const admin = isAdmin(ctx.member);
      const staff = isStaff(ctx.member);
      const can = { everyone: true, staff, moderator: mod, admin } as const;
      const visible = all().filter((c) => can[c.access ?? 'everyone']);
      const embed = new EmbedBuilder()
        .setColor(0xf2c14e)
        .setTitle('🎰 Card Casino commands')
        .setDescription('Every command works with `!` and as a `/slash` command.');
      for (const cat of Object.keys(CATEGORY_TITLE) as Command['category'][]) {
        const cmds = visible.filter((c) => c.category === cat);
        if (!cmds.length) continue;
        embed.addFields({
          name: CATEGORY_TITLE[cat],
          value: cmds.map((c) => `\`${usageOf(c)}\` ${c.description}`).join('\n').slice(0, 1024),
        });
      }
      await ctx.reply({ embeds: [embed] }, { private: true });
    },
  };
}
