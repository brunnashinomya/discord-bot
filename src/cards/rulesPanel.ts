/**
 * The card rules (the same text as !cards-rules) pinned in #cards, so "how to earn cards" is always visible.
 * Kept up to date automatically: on start (game.yml values may have changed), after /setup-server and
 * whenever a moderator edits or resets the rules text.
 */
import { EmbedBuilder, type Guild } from 'discord.js';
import { resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { chunkText, getRulesText } from '../economy/rulesText.js';
import { logger } from '../util/logger.js';

/** Footer that marks the pinned rules message, so the bot finds and edits it instead of posting a new one. */
const MARKER = 'Card rules · kept up to date by the bot';

export async function rulesEmbeds(): Promise<EmbedBuilder[]> {
  const chunks = chunkText(await getRulesText());
  return chunks.map((chunk, i) => {
    const embed = new EmbedBuilder().setColor(0xf2c14e).setDescription(chunk);
    return i === chunks.length - 1 ? embed.setFooter({ text: MARKER }) : embed;
  });
}

/** Posts and pins the rules in #cards, or edits the pinned copy. Returns what it did, for reports. */
export async function syncPinnedRules(guild: Guild): Promise<'posted' | 'updated' | 'no-channel'> {
  const channel = resolveTextChannel(guild, game().channels.cards);
  if (!channel) return 'no-channel';
  const embeds = await rulesEmbeds();
  const pinned = await channel.messages.fetchPins().catch(() => undefined);
  const mine = pinned?.items
    .map((pin) => pin.message)
    .find((m) => m.author.id === guild.client.user.id && m.embeds.some((e) => e.footer?.text === MARKER));
  if (mine) {
    await mine.edit({ embeds });
    return 'updated';
  }
  const msg = await channel.send({ embeds });
  await msg.pin().catch((err: Error) => logger.warn({ err }, `Could not pin the card rules in #${channel.name}`));
  return 'posted';
}

/** Same as syncPinnedRules, but never throws (used after rule edits and on start). */
export async function refreshPinnedRules(guild: Guild): Promise<void> {
  await syncPinnedRules(guild).catch((err: unknown) => logger.warn({ err }, 'Could not update the pinned card rules'));
}
