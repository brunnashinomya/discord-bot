/**
 * Texts the bot posts for the team (welcome, rules, responsible gaming), written in config/texts/<name>.md.
 * `/post-text` posts one in its channel; running it again edits the same message(s) in place, so the
 * channel never fills up with copies. Placeholders like {prefix} work, and channel names written as
 * #📜│rules become clickable channel links.
 *
 * Each text has two versions:
 *   bot-on   config/texts/<name>.md          the full server, with the card game and rewards sign-up
 *   bot-off  config/texts/bot-off/<name>.md  for when the bot is not running 24/7 (bot features hidden)
 * A text with no bot-off file (e.g. responsible-gaming) uses its bot-on file for both.
 * Switching version edits the same message in place.
 *
 * Banner: an image at config/texts/banners/<name>.png (or .jpg, .jpeg, .gif, .webp) is posted as the
 * first message, above the text, for both versions. Adding or removing a banner reposts the whole text,
 * because Discord can't insert a message above one already posted.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ChannelType, MessageFlags, type Guild, type GuildTextBasedChannel } from 'discord.js';
import { resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { fillPlaceholders } from '../economy/rulesText.js';

/** Texts that can be posted. The file is config/texts/<name>.md; the channel is found by the same name. */
export const POSTED_TEXTS = ['welcome', 'rules', 'responsible-gaming'] as const;
export type PostedTextName = (typeof POSTED_TEXTS)[number];

/** bot-on = the full server; bot-off = for when the bot is not running (its channels are hidden). */
export const TEXT_VERSIONS = ['bot-on', 'bot-off'] as const;
export type TextVersion = (typeof TEXT_VERSIONS)[number];

/** Discord's limit for one message. Longer texts are split on blank lines into several messages. */
const MAX_MESSAGE = 2000;

const settingKey = (name: PostedTextName) => `postedText:${name}`;

/** Replaces "#channel-name" with a clickable <#id> for every channel of the server (longest names first). */
export function linkChannels(text: string, channels: { id: string; name: string }[]): string {
  return [...channels]
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((out, ch) => out.split(`#${ch.name}`).join(`<#${ch.id}>`), text);
}

/** Splits a text into messages of at most `max` characters, only between paragraphs (blank lines). */
export function splitMessages(text: string, max = MAX_MESSAGE): string[] {
  const parts: string[] = [];
  let current = '';
  for (const para of text.trim().split(/\n{2,}/)) {
    if (para.length > max) throw new Error(`One paragraph is ${para.length} characters: the limit is ${max}.`);
    const next = current ? `${current}\n\n${para}` : para;
    if (next.length > max) {
      parts.push(current);
      current = para;
    } else current = next;
  }
  if (current) parts.push(current);
  return parts;
}

function channelFor(guild: Guild, name: PostedTextName): GuildTextBasedChannel | undefined {
  return resolveTextChannel(guild, name === 'welcome' ? game().channels.welcome : name);
}

/** Where a text's file lives, relative to the project folder. */
export function textPath(name: PostedTextName, version: TextVersion): string {
  return version === 'bot-off' ? `config/texts/bot-off/${name}.md` : `config/texts/${name}.md`;
}

const BANNER_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'] as const;

/** The banner image for a text (config/texts/banners/<name>.<ext>), if there is one. Absolute path. */
export function findBanner(name: PostedTextName): string | undefined {
  return BANNER_EXTENSIONS.map((ext) => join(process.cwd(), 'config', 'texts', 'banners', `${name}.${ext}`)).find(
    (p) => existsSync(p),
  );
}

/** Reads a text. A missing bot-off file falls back to the bot-on file (`fallback: true`). */
export function readText(name: PostedTextName, version: TextVersion): { text: string; fallback: boolean } {
  const read = (v: TextVersion) => readFileSync(join(process.cwd(), textPath(name, v)), 'utf8').replace(/\r\n/g, '\n');
  if (version === 'bot-off' && existsSync(join(process.cwd(), textPath(name, 'bot-off')))) {
    return { text: read('bot-off'), fallback: false };
  }
  try {
    return { text: read('bot-on'), fallback: version === 'bot-off' };
  } catch {
    throw new Error(`There is no text for ${name} yet: add ${textPath(name, 'bot-on')}.`);
  }
}

/** Posts the text, or edits the copy posted before. Returns a line for the command's reply. */
export async function postText(guild: Guild, name: PostedTextName, version: TextVersion = 'bot-on'): Promise<string> {
  const channel = channelFor(guild, name);
  if (!channel) throw new Error(`I can't find the ${name} channel. Run /setup-server first.`);
  const channels = guild.channels.cache
    .filter((c) => c.type !== ChannelType.GuildCategory && c.type !== ChannelType.GuildVoice)
    .map((c) => ({ id: c.id, name: c.name }));
  const { text, fallback } = readText(name, version);
  const parts = splitMessages(linkChannels(fillPlaceholders(text, game()), channels));
  const banner = findBanner(name);
  const bannerFile = banner ? [{ attachment: banner, name: basename(banner) }] : [];
  const total = parts.length + (banner ? 1 : 0);

  const stored = await db().guildSetting.findUnique({ where: { key: settingKey(name) } });
  const before = stored
    ? (JSON.parse(stored.value) as {
        channelId: string;
        messageIds: string[];
        version?: TextVersion;
        banner?: boolean;
      })
    : undefined;
  const old =
    before?.channelId === channel.id
      ? await Promise.all(before.messageIds.map((id) => channel.messages.fetch(id).catch(() => undefined)))
      : [];
  const options = { allowedMentions: { parse: [] }, flags: MessageFlags.SuppressEmbeds } as const;

  let ids: string[];
  let verb: string;
  if (old.length === total && old.every((m) => m) && (before?.banner ?? false) === !!banner) {
    // Re-upload the banner so a replaced image file shows up; `attachments: []` drops the old image.
    if (banner) await old[0]!.edit({ files: bannerFile, attachments: [] });
    const textMessages = banner ? old.slice(1) : old;
    for (const [i, m] of textMessages.entries()) await m!.edit({ content: parts[i], allowedMentions: { parse: [] } });
    ids = old.map((m) => m!.id);
    verb = 'Updated';
  } else {
    for (const m of old) await m?.delete().catch(() => undefined);
    ids = [];
    if (banner) ids.push((await channel.send({ files: bannerFile, ...options })).id);
    for (const content of parts) ids.push((await channel.send({ content, ...options })).id);
    verb = 'Posted';
  }
  const value = JSON.stringify({ channelId: channel.id, messageIds: ids, version, banner: !!banner });
  await db().guildSetting.upsert({
    where: { key: settingKey(name) },
    create: { key: settingKey(name), value },
    update: { value },
  });
  const switched = before?.version && before.version !== version ? ` (was ${before.version})` : '';
  const note = fallback ? ` There is no ${textPath(name, 'bot-off')}, so the bot-on text was used.` : '';
  const withBanner = banner ? ` with the banner ${basename(banner)}` : '';
  return (
    `${verb} the **${version}** ${name} text${switched}${withBanner} in ${channel} ` +
    `(${total} message${total > 1 ? 's' : ''}).${note}`
  );
}
