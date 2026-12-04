import { PermissionFlagsBits, type Guild, type GuildMember } from 'discord.js';
import { game } from '../config/game.js';
import { logger } from '../util/logger.js';
import { resolveRole } from './resolve.js';

export function isAdmin(member: GuildMember): boolean {
  return member.permissions.has(PermissionFlagsBits.Administrator);
}

/** Moderator = the configured Moderator role, or Manage Server / Administrator permission. */
export function isModerator(member: GuildMember): boolean {
  if (isAdmin(member) || member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  const role = resolveRole(member.guild, game().roles.moderator);
  return !!role && member.roles.cache.has(role.id);
}

/** Staff = a moderator (see isModerator), or a member of the Team, Founder or Community Manager role. */
export function isStaff(member: GuildMember): boolean {
  if (isModerator(member)) return true;
  const { team, founder, communityManager } = game().roles;
  return [team, founder, communityManager].some((ref) => {
    const role = resolveRole(member.guild, ref);
    return !!role && member.roles.cache.has(role.id);
  });
}

/**
 * Ids of every staff member (see isStaff), to keep them off the leaderboards and the Hall of Fame.
 * Uses the member cache (kept up to date by the Server Members intent), loading it fully when needed.
 */
export async function staffMemberIds(guild: Guild): Promise<Set<string>> {
  if (guild.members.cache.size < guild.memberCount) await guild.members.fetch().catch(() => undefined);
  return new Set(guild.members.cache.filter((m) => !m.user.bot && isStaff(m)).map((m) => m.id));
}

let warnedNoVerifiedRole = false;

/**
 * Verified = has the Verified role. Moderators always count as verified.
 * If the Verified role does not exist yet (server not set up), everyone counts as verified.
 */
export function isVerified(member: GuildMember): boolean {
  if (member.user.bot) return false;
  if (isModerator(member)) return true;
  const role = resolveRole(member.guild, game().roles.verified);
  if (!role) {
    if (!warnedNoVerifiedRole) {
      logger.warn(`Verified role "${game().roles.verified}" not found: treating every member as verified. Run /setup-server.`);
      warnedNoVerifiedRole = true;
    }
    return true;
  }
  return member.roles.cache.has(role.id);
}
