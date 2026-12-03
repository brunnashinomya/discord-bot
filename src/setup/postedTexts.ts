/**
 * Texts the bot posts for the team (welcome, rules, responsible gaming), written in config/texts/<name>.md.
 * `/post-text` posts one in its channel; running it again edits the same message(s) in place, so the
 * channel never fills up with copies. Placeholders like {prefix} work, and channel names written as
 * #📜│rules become clickable channel links.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChannelType, MessageFlags, type Guild, type GuildTextBasedChannel } from 'discord.js';
import { resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import { fillPlaceholders } from '../economy/rulesText.js';

/** Texts that can be posted. The file is config/texts/<name>.md; the channel is found by the same name. */
export const POSTED_TEXTS = ['welcome', 'rules', 'responsible-gaming'] as const;
export type PostedTextName = (typeof POSTED_TEXTS)[number];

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

function readText(name: PostedTextName): string {
  try {
    return readFileSync(join(process.cwd(), 'config', 'texts', `${name}.md`), 'utf8').replace(/\r\n/g, '\n');
  } catch {
    throw new Error(`There is no text for ${name} yet: add config/texts/${name}.md.`);
  }
}

/** Posts the text, or edits the copy posted before. Returns a line for the command's reply. */
export async function postText(guild: Guild, name: PostedTextName): Promise<string> {
  const channel = channelFor(guild, name);
  if (!channel) throw new Error(`I can't find the ${name} channel. Run /setup-server first.`);
  const channels = guild.channels.cache
    .filter((c) => c.type !== ChannelType.GuildCategory && c.type !== ChannelType.GuildVoice)
    .map((c) => ({ id: c.id, name: c.name }));
  const parts = splitMessages(linkChannels(fillPlaceholders(readText(name), game()), channels));

  const stored = await db().guildSetting.findUnique({ where: { key: settingKey(name) } });
  const before = stored ? (JSON.parse(stored.value) as { channelId: string; messageIds: string[] }) : undefined;
  const old =
    before?.channelId === channel.id
      ? await Promise.all(before.messageIds.map((id) => channel.messages.fetch(id).catch(() => undefined)))
      : [];
  const options = { allowedMentions: { parse: [] }, flags: MessageFlags.SuppressEmbeds } as const;

  let ids: string[];
  let verb: string;
  if (old.length === parts.length && old.every((m) => m)) {
    for (const [i, m] of old.entries()) await m!.edit({ content: parts[i], allowedMentions: { parse: [] } });
    ids = old.map((m) => m!.id);
    verb = 'Updated';
  } else {
    for (const m of old) await m?.delete().catch(() => undefined);
    ids = [];
    for (const content of parts) ids.push((await channel.send({ content, ...options })).id);
    verb = 'Posted';
  }
  const value = JSON.stringify({ channelId: channel.id, messageIds: ids });
  await db().guildSetting.upsert({
    where: { key: settingKey(name) },
    create: { key: settingKey(name), value },
    update: { value },
  });
  return `${verb} the ${name} text in ${channel} (${parts.length} message${parts.length > 1 ? 's' : ''}).`;
}
