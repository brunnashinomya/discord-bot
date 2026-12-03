/**
 * The server structure from config/server-layout.yml, and the permission overwrites for each
 * access level. Pure functions (no Discord calls) so they can be unit tested.
 */
import { readFileSync } from 'node:fs';
import type { PermissionsString } from 'discord.js';
import { parse } from 'yaml';
import { z } from 'zod';
import { normName, slugName } from '../bot/resolve.js';
import { GameConfigSchema, type GameConfig } from '../config/game.js';

export const ACCESS_LEVELS = ['public', 'readonly', 'verify', 'support', 'vip', 'creators', 'team', 'mods'] as const;
export type Access = (typeof ACCESS_LEVELS)[number];
export const CHANNEL_TYPES = ['text', 'announcement', 'forum', 'voice', 'stage'] as const;
export type LayoutChannelType = (typeof CHANNEL_TYPES)[number];
export type ChannelKey = keyof GameConfig['channels'];
const CHANNEL_KEYS = Object.keys(GameConfigSchema.shape.channels.shape) as [ChannelKey, ...ChannelKey[]];

const ChannelSpecSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    key: z.enum(CHANNEL_KEYS).optional(),
    type: z.enum(CHANNEL_TYPES).default('text'),
    access: z.enum(ACCESS_LEVELS).optional(),
    topic: z.string().max(1024).optional(),
    tags: z.array(z.string().min(1).max(20)).max(20).default([]),
  })
  .refine((c) => !!c.name !== !!c.key, { message: 'each channel needs either "name" or "key" (not both)' });

const LayoutSchema = z.object({
  categories: z
    .array(
      z.object({
        name: z.string().min(1).max(100).optional(),
        /** Old names of this category: an existing category with one of them is renamed instead of duplicated. */
        formerly: z.array(z.string().min(1).max(100)).default([]),
        access: z.enum(ACCESS_LEVELS).default('public'),
        channels: z.array(ChannelSpecSchema).min(1),
      }),
    )
    .min(1),
});

export interface LayoutChannel {
  name: string;
  key?: ChannelKey;
  type: LayoutChannelType;
  access: Access;
  topic?: string;
  tags: string[];
}

export interface LayoutCategory {
  name?: string;
  formerly: string[];
  access: Access;
  channels: LayoutChannel[];
}

/** Parses the layout YAML and fills bot channel names from game.yml. Throws with a readable message. */
export function parseLayout(yamlText: string, cfg: GameConfig): LayoutCategory[] {
  const parsed = LayoutSchema.safeParse(parse(yamlText) ?? {});
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid server layout:\n${lines.join('\n')}`);
  }
  const seen = new Set<string>();
  return parsed.data.categories.map((cat) => ({
    name: cat.name,
    formerly: cat.formerly,
    access: cat.access,
    channels: cat.channels.map((ch) => {
      const name = ch.key ? cfg.channels[ch.key] : ch.name!;
      if (!name) throw new Error(`Invalid server layout: "${ch.key}" is switched off in game.yml (channels.${ch.key} is empty)`);
      if (seen.has(name)) throw new Error(`Invalid server layout: channel "${name}" is listed twice`);
      seen.add(name);
      return { name, key: ch.key, type: ch.type, access: ch.access ?? cat.access, topic: ch.topic, tags: ch.tags };
    }),
  }));
}

export function loadLayout(path: string, cfg: GameConfig): LayoutCategory[] {
  return parseLayout(readFileSync(path, 'utf8'), cfg);
}

/** Bot channels (game.yml → channels) that the layout does not create. Switched-off ones ("") are fine. */
export function missingBotChannels(layout: LayoutCategory[], cfg: GameConfig): ChannelKey[] {
  const keys = new Set(layout.flatMap((c) => c.channels.map((ch) => ch.key)));
  return CHANNEL_KEYS.filter((k) => cfg.channels[k] && !keys.has(k) && !/^\d{17,20}$/.test(cfg.channels[k]));
}

// ---------------------------------------------------------------------------
// Permission overwrites
// ---------------------------------------------------------------------------

export type Perms = Partial<Record<PermissionsString, boolean>>;
export type RoleSlot = 'everyone' | 'verified' | 'moderator' | 'team' | 'founder' | 'creator' | 'vip';
export interface Overwrite {
  role: RoleSlot;
  perms: Perms;
}

const isVoice = (t: LayoutChannelType | 'category') => t === 'voice' || t === 'stage';

/** What a member of a private area (VIP, creators, team) may do there. */
function memberPerms(type: LayoutChannelType | 'category'): Perms {
  const p: Perms = { ViewChannel: true, ReadMessageHistory: true, SendMessages: true, AddReactions: true };
  if (!isVoice(type)) p.SendMessagesInThreads = true;
  if (isVoice(type) || type === 'category') Object.assign(p, { Connect: true, Speak: true });
  return p;
}

const NO_WRITE: Perms = {
  SendMessages: false,
  SendMessagesInThreads: false,
  CreatePublicThreads: false,
  CreatePrivateThreads: false,
};
const STAFF_WRITE: Perms = { SendMessages: true, SendMessagesInThreads: true, CreatePublicThreads: true };

const privateTo = (roles: RoleSlot[], type: LayoutChannelType | 'category'): Overwrite[] => [
  { role: 'everyone', perms: { ViewChannel: false } },
  ...roles.map((role) => ({ role, perms: memberPerms(type) })),
];

/** Role overwrites for an access level. Founder normally has Administrator; it is listed anyway in case it does not. */
export function accessOverwrites(access: Access, type: LayoutChannelType | 'category'): Overwrite[] {
  switch (access) {
    case 'public':
      return [];
    case 'readonly':
      return [
        { role: 'everyone', perms: NO_WRITE },
        { role: 'team', perms: STAFF_WRITE },
        { role: 'moderator', perms: STAFF_WRITE },
      ];
    case 'verify':
      return [
        { role: 'everyone', perms: { ViewChannel: true, ReadMessageHistory: true, AddReactions: false, ...NO_WRITE } },
        { role: 'verified', perms: { ViewChannel: false } },
      ];
    case 'support':
      // Members cannot write in the channel itself, only inside their private ticket thread.
      // Manage Threads lets the team see and answer every private ticket thread.
      return [
        { role: 'everyone', perms: { ...NO_WRITE, SendMessagesInThreads: true } },
        { role: 'team', perms: { ManageThreads: true, SendMessagesInThreads: true } },
        { role: 'moderator', perms: { ManageThreads: true, SendMessagesInThreads: true } },
      ];
    case 'vip':
      return privateTo(['vip', 'team', 'founder'], type);
    case 'creators':
      return privateTo(['creator', 'team', 'founder'], type);
    case 'team':
      return privateTo(['team', 'founder'], type);
    case 'mods':
      return privateTo(['moderator', 'founder'], type);
  }
}

/** Permissions the bot gives itself in every text-like channel it creates. */
export const BOT_CHANNEL_PERMS: Perms = {
  ViewChannel: true,
  SendMessages: true,
  SendMessagesInThreads: true,
  EmbedLinks: true,
  AttachFiles: true,
  AddReactions: true,
  ReadMessageHistory: true,
  ManageMessages: true,
  ManageThreads: true,
  CreatePrivateThreads: true,
};

/** Keeps only the permissions the bot itself has (Discord refuses overwrites with permissions you lack). */
export function filterPerms(perms: Perms, botHas: (p: PermissionsString) => boolean, missing: Set<string>): Perms {
  const out: Perms = {};
  for (const [name, value] of Object.entries(perms) as [PermissionsString, boolean][]) {
    if (botHas(name)) out[name] = value;
    else missing.add(name);
  }
  return out;
}

/** What matchExisting needs from a channel. */
export interface NamedChannel {
  name: string;
}

/**
 * Finds the existing channel for a layout entry: an exact name match first (emoji variation and
 * case ignored), otherwise the only channel whose name matches without emoji/separators
 * ("cards" → "🃏│cards") and that `fits` (same kind of channel, so an old text channel is not
 * reused for a forum). Used to upgrade servers built by an older setup.
 */
export function matchExisting<T extends NamedChannel>(channels: T[], name: string, fits: (c: T) => boolean): T | undefined {
  const exact = channels.find((c) => normName(c.name) === normName(name));
  if (exact) return exact;
  const slug = slugName(name);
  if (!slug) return undefined;
  const loose = channels.filter((c) => slugName(c.name) === slug && fits(c));
  return loose.length === 1 ? loose[0] : undefined;
}

/** True if the numbers are already strictly ascending (channels listed top → bottom). */
export const isAscending = (positions: number[]) => positions.every((p, i) => i === 0 || p > positions[i - 1]!);

/**
 * `all`: every role the bot can move, bottom → top. `wanted`: some of them, in the order they
 * should appear top → bottom. Returns the new bottom → top list: the wanted roles are put in
 * order inside the slots they already occupy, every other role stays where it is.
 * Returns undefined if they are already in order.
 */
export function fillSlots<T>(all: T[], wanted: T[]): T[] | undefined {
  const bottomUp = [...wanted].reverse();
  const current = all.filter((r) => wanted.includes(r));
  if (current.every((r, i) => r === bottomUp[i])) return undefined;
  let next = 0;
  return all.map((r) => (wanted.includes(r) ? bottomUp[next++]! : r));
}
