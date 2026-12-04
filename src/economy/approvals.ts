/**
 * ♦ Diamonds (memes) and ♣ Clubs (suggestions and bug reports): a staff member (see isStaff) reacts with the configured emoji
 * on a member's message. Each message pays only once, however many staff members react.
 * Memes can also earn viral points from member reactions, with or without an approval (see memeViral.ts).
 *
 * Staff picks: in the channels listed in game.yml staffPicks, the same reactions are worth the same as in their own
 * channels: ♦️ = diamonds.pointsPerApproval ♦ points (like a meme approval), ♣️ = one ♣ card. Once per post, within
 * the suit's own limits. Staff members never receive staff picks.
 */
import type { Guild, GuildMember, Message, MessageReaction, PartialMessageReaction, PartialUser, User } from 'discord.js';
import { isStaff } from '../bot/permissions.js';
import { channelInList, channelMatches, identity } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { recordInteraction } from '../cards/service.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import type { RewardKind } from '../db/types.js';
import type { Suit } from '../cards/deck.js';
import { emojiMatches } from '../util/emoji.js';
import { logger } from '../util/logger.js';
import { awardPoints } from './ledger.js';

/** Claims the reward slot for a message. False if it was already rewarded. */
export async function claimRewardSlot(messageId: string, kind: RewardKind, memberId: string, points = 0): Promise<boolean> {
  try {
    await db().rewardedMessage.create({ data: { messageId, kind, memberId, points } });
    return true;
  } catch {
    return false;
  }
}

/** Returns true if the reaction was a staff approval (handled). */
export async function onReactionForApprovals(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<boolean> {
  const cfg = game();
  const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!message?.inGuild() || !message.author || message.author.bot) return false;

  // Forum posts are threads: match the thread itself or the forum/channel it lives in.
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  const inChannel = (ref: string) =>
    channelMatches(message.guild, message.channelId, ref) || (!!parentId && channelMatches(message.guild, parentId, ref));

  const isDiamond = emojiMatches(reaction.emoji, cfg.diamonds.approveEmoji);
  const isClub = emojiMatches(reaction.emoji, cfg.clubs.approveEmoji);
  if (!isDiamond && !isClub) return false;

  const inMemes = inChannel(cfg.channels.memes);
  const isBugReport = inChannel(cfg.channels.bugReports);
  const inFeedback = isBugReport || inChannel(cfg.channels.suggestions);
  // Channels with their own suit rule only take their own emoji; every other channel can get a staff pick.
  const pickSuit: Suit | null =
    inMemes || inFeedback || !staffPickChannelAllowed(message.guild, message.channelId, parentId)
      ? null
      : isDiamond && cfg.diamonds.enabled
        ? 'diamonds'
        : isClub && cfg.clubs.enabled
          ? 'clubs'
          : null;
  const isMeme = cfg.diamonds.enabled && inMemes && isDiamond;
  const isSuggestion = cfg.clubs.enabled && inFeedback && isClub;
  if (!isMeme && !isSuggestion && !pickSuit) return false;

  const mod = await message.guild.members.fetch(user.id).catch(() => undefined);
  if (!mod || !isStaff(mod)) return false;
  if (mod.id === message.author.id) return true; // no self-approval
  const author = await message.guild.members.fetch(message.author.id).catch(() => undefined);
  if (!author) return true;
  const who = identity(author);

  if (pickSuit) {
    await staffPick(message, author, mod, pickSuit);
    return true;
  }

  if (isMeme) {
    const points = cfg.diamonds.pointsPerApproval;
    if (!(await claimRewardSlot(message.id, 'MEME', author.id, points))) return true;
    await recordInteraction(who, 'memesApproved');
    const res = await awardPoints(who, 'diamonds', points);
    logger.info({ author: author.id, mod: mod.id, points }, 'Meme approved');
    if (res.granted.length) await announceGrants(message.channel, author, res.granted, 'the team loved your meme ♦');
    // ♦ = approved, points added (same emoji the staff approve with); ⏳ = card limit reached, paid automatically later.
    else await message.react(res.capped ? '⏳' : cfg.diamonds.approveEmoji).catch(() => undefined);
    return true;
  }

  if (!(await claimRewardSlot(message.id, 'SUGGESTION', author.id))) return true;
  await recordInteraction(who, 'suggestionsApproved');
  const res = await awardPoints(who, 'clubs', 1);
  logger.info({ author: author.id, mod: mod.id, bugReport: isBugReport }, 'Feedback approved');
  const why = isBugReport ? 'the team approved your bug report ♣' : 'the team approved your suggestion ♣';
  if (res.granted.length) await announceGrants(message.channel, author, res.granted, why);
  else await message.react('⏳').catch(() => undefined); // weekly limit reached, paid automatically next week
  return true;
}

/** Staff picks are allowed here: in staffPicks.channels (if any are listed) and not in staffPicks.excludedChannels. */
export function staffPickChannelAllowed(guild: Guild, channelId: string, parentId: string | null): boolean {
  const cfg = game().staffPicks;
  if (!cfg.enabled) return false;
  const ids = [channelId, ...(parentId ? [parentId] : [])];
  if (cfg.channels.length > 0 && !ids.some((id) => channelInList(guild, id, cfg.channels))) return false;
  return !ids.some((id) => channelInList(guild, id, cfg.excludedChannels));
}

/**
 * Staff pick: worth the same as the reaction in its own channel (♦️ = a meme approval's points, ♣️ = one ♣ card),
 * within that suit's limits. Over a limit one card waits (⏳) and is paid automatically at the reset.
 */
async function staffPick(message: Message<true>, author: GuildMember, mod: GuildMember, suit: Suit): Promise<void> {
  const cfg = game();
  if (isStaff(author)) return; // staff do not receive staff picks
  const points = suit === 'diamonds' ? cfg.diamonds.pointsPerApproval : 1;
  if (!(await claimRewardSlot(message.id, 'STAFF_PICK', author.id, points))) return; // this post already paid
  const res = await awardPoints(identity(author), suit, points);
  logger.info({ author: author.id, mod: mod.id, suit, points, channel: message.channelId }, 'Staff pick');
  const symbol = suit === 'diamonds' ? '♦' : '♣';
  if (res.granted.length) await announceGrants(message.channel, author, res.granted, `the team picked your post ${symbol}`);
  // Like a meme approval: the bot's own ♦️ confirms the points were counted; ⏳ = limit reached.
  else await message.react(res.capped ? '⏳' : cfg.diamonds.approveEmoji).catch(() => undefined);
}
