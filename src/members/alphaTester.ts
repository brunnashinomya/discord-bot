/**
 * Alpha Tester: during alpha, EVERY member who passes verification gets the role automatically.
 * There is nothing to click: being here during alpha is what makes you a tester.
 *
 * At launch, set `alphaTester.autoAssign: false` in config/game.yml so new members stop getting it,
 * then rename the role to "OG" (in Discord AND in `roles.alphaTester`). Early members keep it as
 * proof they were here from the beginning, helping build Flush.io.
 */
import type { Guild, GuildMember } from 'discord.js';
import { modLog } from '../bot/modlog.js';
import { allMembers, resolveRole, resolveTextChannel } from '../bot/resolve.js';
import { game } from '../config/game.js';
import { logger } from '../util/logger.js';

const REASON = 'Joined during alpha';
/** Title of the old "Become an Alpha Tester" button panel, removed from the welcome channel on start. */
const OLD_PANEL_TITLE = '🧪 Help us test';

/** Gives the Alpha Tester role to a verified member (if auto-assign is on). True if it was added now. */
export async function giveAlphaTester(member: GuildMember): Promise<boolean> {
  if (!game().alphaTester.autoAssign || member.user.bot) return false;
  const role = resolveRole(member.guild, game().roles.alphaTester);
  if (!role || member.roles.cache.has(role.id)) return false;
  try {
    await member.roles.add(role, REASON);
    return true;
  } catch (err) {
    await modLog(member.guild, `⚠️ I could not give **${role.name}** to ${member}: ${(err as Error).message}`);
    return false;
  }
}

/**
 * On start: gives the role to every verified member who does not have it yet (members verified
 * before this feature, or while the bot was offline), and removes the old button panel.
 */
export async function syncAlphaTesters(guild: Guild): Promise<void> {
  await removeOldAlphaPanel(guild);
  if (!game().alphaTester.autoAssign) return;
  const role = resolveRole(guild, game().roles.alphaTester);
  const verified = resolveRole(guild, game().roles.verified);
  if (!role || !verified) {
    logger.warn('Alpha Tester or Verified role not found: run /setup-server. Skipping the Alpha Tester sync.');
    return;
  }
  const members = await allMembers(guild).catch(() => undefined);
  if (!members) return;
  let added = 0;
  for (const m of members.values()) {
    if (m.user.bot || !m.roles.cache.has(verified.id) || m.roles.cache.has(role.id)) continue;
    if (
      await m.roles
        .add(role, REASON)
        .then(() => true)
        .catch(() => false)
    )
      added++;
  }
  if (added) {
    logger.info(`Gave ${role.name} to ${added} verified members`);
    await modLog(guild, `🧪 Gave **${role.name}** to ${added} verified member(s) who did not have it yet.`);
  }
}

async function removeOldAlphaPanel(guild: Guild): Promise<void> {
  const channel = resolveTextChannel(guild, game().channels.welcome);
  if (!channel) return;
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => undefined);
  const old = recent?.filter((m) => m.author.id === guild.client.user.id && m.embeds[0]?.title === OLD_PANEL_TITLE);
  for (const m of old?.values() ?? []) await m.delete().catch(() => undefined);
}
