import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';

const ref = z.string().min(1);
const refList = z.array(ref).default([]);

export const GameConfigSchema = z.object({
  prefix: z.string().min(1).default('!'),
  timezone: z.string().default('UTC'),
  brand: z
    .object({
      name: z.string().min(1).default('our casino'),
      /** Website where players message support (account, deposit, withdrawal). Empty = not shown. */
      websiteUrl: z.union([z.url(), z.literal('')]).default(''),
      /** Help Centre with guides, shown next to the website link in tickets. Empty = not shown. */
      helpCentreUrl: z.union([z.url(), z.literal('')]).default(''),
    })
    .prefault({}),
  channels: z.object({
    verify: ref.default('verify'),
    welcome: ref.default('welcome'),
    registration: ref.default('rewards-signup'),
    cards: ref.default('cards'),
    arcade: ref.default('arcade'),
    memes: ref.default('memes'),
    suggestions: ref.default('suggestions'),
    bugReports: ref.default('bug-reports'),
    /** Support tickets. "" = switched off (no channel, no panel). */
    support: z.string().default('support-ticket'),
    teamChat: ref.default('team-chat'),
    modLog: ref.default('mod-log'),
    hallOfFame: ref.default('hall-of-fame'),
  }),
  roles: z.object({
    verified: ref.default('Verified'),
    player: ref.default('Player'),
    moderator: ref.default('Moderator'),
    team: ref.default('Team'),
    founder: ref.default('Founder'),
    communityManager: ref.default('Community Manager'),
    creator: ref.default('Creator'),
    vip: ref.default('VIP'),
    alphaTester: ref.default('Alpha Tester'),
    /**
     * Role a verification bot (e.g. Security) gives on join and REMOVES once the member is verified.
     * When it is removed, this bot gives `verified`. Empty = not used.
     */
    unverified: z.string().default(''),
  }),
  /** During alpha every verified member gets roles.alphaTester. Set false at launch (then rename the role to OG). */
  alphaTester: z.object({ autoAssign: z.boolean().default(true) }).default({ autoAssign: true }),
  announceRewardsIn: z.enum(['same', 'cards']).default('same'),
  drops: z.object({
    enabled: z.boolean().default(true),
    channels: refList,
    minMessagesBetweenDrops: z.number().int().min(0).default(25),
    cooldownMinutes: z.number().min(0).default(20),
    chancePerMessage: z.number().min(0).max(1).default(0.15),
    maxDropsPerHour: z.number().int().min(1).default(2),
    expireMinutes: z.number().min(1).default(10),
    claimEmoji: z.string().default('🃏'),
  }),
  leaderboard: z.object({
    size: z.number().int().min(1).max(25).default(20),
    minUniqueCards: z.number().int().min(0).default(5),
    minAllTimeCards: z.number().int().min(0).default(5),
  }),
  hearts: z.object({
    enabled: z.boolean().default(true),
    channels: refList,
    excludedChannels: refList,
    minChars: z.number().int().min(0).default(20),
    minWords: z.number().int().min(0).default(4),
    cooldownSeconds: z.number().min(0).default(45),
    duplicateWindow: z.number().int().min(0).default(20),
    pointsPerMessage: z.number().min(0).default(1),
    pointsPerReactionReceived: z.number().min(0).default(0.5),
    maxReactionsCountedPerMessage: z.number().int().min(0).default(3),
    /** Points for GIVING a reaction to another member's message (0 = off). */
    pointsPerReactionGiven: z.number().min(0).default(0.25),
    /** Each member earns "reaction given" points for at most N different emoji per message. */
    maxReactionsGivenPerMessage: z.number().int().min(0).default(2),
    /** Reactions on messages older than this earn nothing for the reactor. */
    reactionGivenMaxAgeHours: z.number().positive().default(48),
    /** Daily cap of "reaction given" points per member. */
    maxReactionGivenPointsPerDay: z.number().min(0).default(2),
    pointsPerCard: z.number().positive().default(30),
    maxCardsPerDay: z.number().int().min(0).default(2),
  }),
  diamonds: z.object({
    enabled: z.boolean().default(true),
    approveEmoji: z.string().default('♦️'),
    pointsPerApproval: z.number().min(0).default(1),
    /**
     * Distinct verified members (not the author, not bots, not the approval emoji) reacting to a meme.
     * Each threshold reached pays `pointsPerViralTier` once, with or without a moderator approval.
     */
    viralTiers: z.array(z.number().int().min(1)).default([5, 10]),
    pointsPerViralTier: z.number().min(0).default(1),
    pointsPerCard: z.number().positive().default(3),
    maxCardsPerDay: z.number().int().min(0).default(1),
  }),
  clubs: z.object({
    enabled: z.boolean().default(true),
    approveEmoji: z.string().default('♣️'),
    maxCardsPerWeek: z.number().int().min(0).default(3),
  }),
  /**
   * Staff picks: in other channels (not memes, suggestions or bug reports), a staff member reacts with
   * diamonds.approveEmoji (= a meme approval's points) or clubs.approveEmoji (= one ♣ card), within that
   * suit's own limits (diamonds.maxCardsPerDay, clubs.maxCardsPerWeek). Staff never receive them.
   */
  staffPicks: z
    .object({
      enabled: z.boolean().default(true),
      /** Only these channels (and threads inside them). Empty = every channel except excludedChannels. */
      channels: refList,
      excludedChannels: refList,
    })
    .prefault({}),
  spades: z.object({
    enabled: z.boolean().default(true),
    playsPerDay: z.number().int().min(1).default(5),
    pointsPerCard: z.number().positive().default(4),
    maxCardsPerDay: z.number().int().min(0).default(1),
  }),
  reset: z.object({
    adminOnly: z.boolean().default(false),
  }),
  /** Community stats: activity, retention, /community-stats and the weekly report (docs/community-stats.md). */
  stats: z
    .object({
      /** false = nothing is recorded and no report is posted. */
      enabled: z.boolean().default(true),
      /** Messages in these channels (and their threads) are not counted. */
      excludedChannels: refList,
      /** Leave staff (Moderator, Team, Founder, Community Manager, admins) out of every number. */
      excludeStaff: z.boolean().default(true),
      /** Invite code → readable name in the reports, e.g. { "aB3dE9": "X bio" }. */
      inviteLabels: z.record(z.string(), z.string()).default({}),
      weeklyReport: z
        .object({
          enabled: z.boolean().default(true),
          /** Channel for the report. "" = channels.modLog. */
          channel: z.string().default(''),
          day: z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']).default('monday'),
          /** Hour (0–23) in `timezone`. */
          hour: z.number().int().min(0).max(23).default(10),
        })
        .prefault({}),
    })
    .prefault({}),
});

export type GameConfig = z.infer<typeof GameConfigSchema>;

let current: GameConfig | undefined;

export function parseGameConfig(yamlText: string): GameConfig {
  const data: unknown = parse(yamlText) ?? {};
  const parsed = GameConfigSchema.safeParse(data);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid game config:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

export function loadGameConfig(path: string): GameConfig {
  current = parseGameConfig(readFileSync(path, 'utf8'));
  return current;
}

/** The loaded game config. Tests can inject one with setGameConfig(). */
export function game(): GameConfig {
  if (!current) throw new Error('Game config not loaded: call loadGameConfig() first');
  return current;
}

export function setGameConfig(cfg: GameConfig): void {
  current = cfg;
}
