import type { Collection, Guild, GuildBasedChannel, GuildMember, GuildTextBasedChannel, Role } from 'discord.js';
import type { MemberIdentity } from '../cards/service.js';

const snowflake = /^\d{17,20}$/;
/** Lower-case, no leading "#", no emoji variation selector (so "🛡️" and "🛡" match). */
export const normName = (s: string) => s.trim().replace(/^#/, '').replace(/️/g, '').toLowerCase();
/** "✅│verify" → "verify": only letters, digits and dashes are kept. */
export const slugName = (s: string) =>
  normName(s)
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/^-+|-+$/g, '');

const loadingMembers = new Map<string, Promise<Collection<string, GuildMember>>>();

/**
 * Every member of the server. Uses the bot's member cache when it is complete (the Server Members intent keeps it
 * up to date after the first load) and asks Discord only when it is not. Discord allows one full member download
 * about every 30 seconds, so callers at the same time share one request. Throws if Discord refuses: never returns
 * a partial list as if it were complete.
 */
export async function allMembers(guild: Guild): Promise<Collection<string, GuildMember>> {
  if (guild.members.cache.size >= guild.memberCount) return guild.members.cache;
  let loading = loadingMembers.get(guild.id);
  if (!loading) {
    loading = guild.members.fetch().finally(() => loadingMembers.delete(guild.id));
    loadingMembers.set(guild.id, loading);
  }
  return loading;
}

/** Finds a role by ID or name (case-insensitive). */
export function resolveRole(guild: Guild, ref: string): Role | undefined {
  if (snowflake.test(ref)) return guild.roles.cache.get(ref);
  return guild.roles.cache.find((r) => normName(r.name) === normName(ref));
}

/**
 * Finds a channel by ID or name (case-insensitive, "#" optional). If no name matches exactly,
 * falls back to the name without emoji/separators ("verify" finds "✅│verify" and vice versa),
 * but only when exactly one channel matches that way.
 */
export function resolveChannel(guild: Guild, ref: string): GuildBasedChannel | undefined {
  if (snowflake.test(ref)) return guild.channels.cache.get(ref);
  const exact = guild.channels.cache.find((c) => normName(c.name) === normName(ref));
  if (exact) return exact;
  const slug = slugName(ref);
  if (!slug) return undefined;
  const loose = guild.channels.cache.filter((c) => !c.isThread() && slugName(c.name) === slug);
  return loose.size === 1 ? loose.first() : undefined;
}

export function resolveTextChannel(guild: Guild, ref: string): GuildTextBasedChannel | undefined {
  const ch = resolveChannel(guild, ref);
  return ch && ch.isTextBased() ? ch : undefined;
}

/** True if `channelId` is the channel referenced by `ref` (ID or name). */
export function channelMatches(guild: Guild, channelId: string, ref: string): boolean {
  if (snowflake.test(ref)) return ref === channelId;
  return resolveChannel(guild, ref)?.id === channelId;
}

export function channelInList(guild: Guild, channelId: string, refs: string[]): boolean {
  return refs.some((r) => channelMatches(guild, channelId, r));
}

/**
 * Resolves a member from a mention, ID, username or display name.
 * Exact matches win over partial ones.
 */
export async function resolveMember(guild: Guild, query: string): Promise<GuildMember | undefined> {
  const q = query.trim();
  if (!q) return undefined;
  const mention = q.match(/^<@!?(\d{17,20})>$/);
  const id = mention?.[1] ?? (snowflake.test(q) ? q : undefined);
  if (id) return guild.members.fetch(id).catch(() => undefined);

  const name = q.replace(/^@/, '').toLowerCase();
  const found = await guild.members.fetch({ query: name, limit: 10 }).catch(() => undefined);
  const pool = [...(found?.values() ?? []), ...guild.members.cache.values()];
  return (
    pool.find((m) => m.user.username.toLowerCase() === name) ??
    pool.find((m) => m.displayName.toLowerCase() === name) ??
    pool.find((m) => m.user.globalName?.toLowerCase() === name) ??
    pool.find((m) => m.displayName.toLowerCase().includes(name) || m.user.username.toLowerCase().includes(name))
  );
}

export function identity(member: GuildMember): MemberIdentity {
  return { id: member.id, username: member.user.username, displayName: member.displayName };
}
