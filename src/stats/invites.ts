/**
 * Invite tracking: remembers how many times each invite was used, so when someone joins we can see which
 * invite's counter went up. Discord does not tell bots which invite a member used, so this is the standard
 * workaround. It needs the bot to have the **Manage Server** permission (to read the invite list); without it
 * joins are still recorded, just without the invite.
 */
import type { Guild, Invite } from 'discord.js';
import { logger } from '../util/logger.js';
import { diffInviteUses } from './metrics.js';

/** Code used for joins through the server's custom URL (discord.gg/yourname). */
export const VANITY = 'vanity';

let uses = new Map<string, number>();
const inviters = new Map<string, string>();
let available = false;
let warned = false;
/** Joins are handled one at a time so two quick joins don't read the same snapshot. */
let queue: Promise<unknown> = Promise.resolve();

async function snapshot(guild: Guild): Promise<Map<string, number> | null> {
  try {
    const invites = await guild.invites.fetch({ cache: false });
    const map = new Map<string, number>();
    for (const inv of invites.values()) {
      map.set(inv.code, inv.uses ?? 0);
      if (inv.inviterId) inviters.set(inv.code, inv.inviterId);
    }
    if (guild.vanityURLCode) {
      const vanity = await guild.fetchVanityData().catch(() => null);
      if (vanity) map.set(VANITY, vanity.uses);
    }
    available = true;
    return map;
  } catch (err) {
    available = false;
    if (!warned) {
      warned = true;
      logger.warn(
        { err: err instanceof Error ? err.message : err },
        'Invite tracking is off: give the bot the "Manage Server" permission to see which invite new members used',
      );
    }
    return null;
  }
}

/** Reads every invite's use count. Call once when the bot starts. */
export async function loadInvites(guild: Guild): Promise<void> {
  const snap = await snapshot(guild);
  if (snap) {
    uses = snap;
    logger.info(`Invite tracking on (${snap.size} invites)`);
  }
}

export function onInviteCreate(invite: Invite): void {
  uses.set(invite.code, invite.uses ?? 0);
  if (invite.inviterId) inviters.set(invite.code, invite.inviterId);
}

/**
 * A limited invite is deleted at its last use, at about the same moment the member joins. The code stays
 * in the snapshot for a few seconds so that join can still be matched to it (diffInviteUses); after that
 * it is forgotten, so a deleted invite is not blamed for a later join.
 */
export function onInviteDelete(invite: Invite): void {
  setTimeout(() => uses.delete(invite.code), 15_000).unref();
}

/** Which invite the member who just joined used, or null when unknown. */
export function attributeJoin(guild: Guild): Promise<{ code: string; inviterId: string | null } | null> {
  const run = async () => {
    const after = await snapshot(guild);
    if (!after) return null;
    const code = diffInviteUses(uses, after);
    uses = after;
    return code ? { code, inviterId: code === VANITY ? null : (inviters.get(code) ?? null) } : null;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

export const inviteTrackingAvailable = () => available;
