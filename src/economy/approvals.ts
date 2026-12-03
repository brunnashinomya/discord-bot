/**
 * ♦ Diamonds (memes) and ♣ Clubs (suggestions and bug reports): a moderator reacts with the configured emoji
 * on a member's message. Each message pays only once, however many moderators react.
 * Memes can also earn viral points from member reactions, with or without an approval (see memeViral.ts).
 */
import type { MessageReaction, PartialMessageReaction, PartialUser, User } from 'discord.js';
import { isModerator } from '../bot/permissions.js';
import { channelMatches, identity } from '../bot/resolve.js';
import { announceGrants } from '../cards/announce.js';
import { recordInteraction } from '../cards/service.js';
import { game } from '../config/game.js';
import { db } from '../db/prisma.js';
import type { RewardKind } from '../db/types.js';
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

/** Returns true if the reaction was a moderator approval (handled). */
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

  const isMeme = cfg.diamonds.enabled && inChannel(cfg.channels.memes) && emojiMatches(reaction.emoji, cfg.diamonds.approveEmoji);
  const isBugReport = inChannel(cfg.channels.bugReports);
  const isSuggestion =
    cfg.clubs.enabled &&
    (isBugReport || inChannel(cfg.channels.suggestions)) &&
    emojiMatches(reaction.emoji, cfg.clubs.approveEmoji);
  if (!isMeme && !isSuggestion) return false;

  const mod = await message.guild.members.fetch(user.id).catch(() => undefined);
  if (!mod || !isModerator(mod)) return false;
  if (mod.id === message.author.id) return true; // no self-approval
  const author = await message.guild.members.fetch(message.author.id).catch(() => undefined);
  if (!author) return true;
  const who = identity(author);

  if (isMeme) {
    const points = cfg.diamonds.pointsPerApproval;
    if (!(await claimRewardSlot(message.id, 'MEME', author.id, points))) return true;
    await recordInteraction(who, 'memesApproved');
    const res = await awardPoints(who, 'diamonds', points, {
      pointsPerCard: cfg.diamonds.pointsPerCard,
      maxCardsPerDay: cfg.diamonds.maxCardsPerDay,
    });
    logger.info({ author: author.id, mod: mod.id, points }, 'Meme approved');
    if (res.granted.length) await announceGrants(message.channel, author, res.granted, 'a moderator loved your meme ♦');
    // ♦ = approved, points added (same emoji the moderators approve with); ⏳ = daily card limit, paid later.
    else await message.react(res.capped ? '⏳' : cfg.diamonds.approveEmoji).catch(() => undefined);
    return true;
  }

  if (!(await claimRewardSlot(message.id, 'SUGGESTION', author.id))) return true;
  await recordInteraction(who, 'suggestionsApproved');
  const res = await awardPoints(who, 'clubs', 1, { pointsPerCard: 1, maxCardsPerWeek: cfg.clubs.maxCardsPerWeek });
  logger.info({ author: author.id, mod: mod.id, bugReport: isBugReport }, 'Feedback approved');
  const why = isBugReport ? 'a moderator approved your bug report ♣' : 'a moderator approved your suggestion ♣';
  if (res.granted.length) await announceGrants(message.channel, author, res.granted, why);
  else await message.react('⏳').catch(() => undefined); // weekly limit reached, paid next week
  return true;
}
