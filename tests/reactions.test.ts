import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/prisma.js';
import { claimRewardSlot } from '../src/economy/approvals.js';
import { claimReactionGiven } from '../src/economy/hearts.js';
import { tiersToPay, viralKind } from '../src/economy/memeViral.js';
import { setupTestDb } from './helpers/testDb.js';

let t: ReturnType<typeof setupTestDb>;
let prisma: Db;

beforeAll(() => {
  t = setupTestDb();
  prisma = t.prisma;
});
afterAll(async () => t.cleanup());
beforeEach(async () => {
  await prisma.reactionGiven.deleteMany({});
});

const give = (messageId: string, reactorId: string, emoji = '👍', now?: Date) =>
  claimReactionGiven({ messageId, reactorId, authorId: 'author', emoji, now });

describe('reaction given (♥ for reacting to other posts)', () => {
  it('pays every member, with no limit on how many people react to the same post', async () => {
    for (const who of ['a', 'b', 'c', 'd', 'e']) expect(await give('m1', who)).toBe(0.25);
  });

  it('pays each member for their first 2 emoji on a post', async () => {
    expect(await give('m2', 'a', '👍')).toBe(0.25);
    expect(await give('m2', 'a', '😂')).toBe(0.25);
    expect(await give('m2', 'a', '🔥')).toBe(0);
    expect(await give('m3', 'a', '👍')).toBe(0.25); // another post pays again
  });

  it('does not pay twice for removing and re-adding the same emoji', async () => {
    expect(await give('m4', 'a', '👍')).toBe(0.25);
    expect(await give('m4', 'a', '👍')).toBe(0);
  });

  it('stops at the daily cap (2 pts = 8 reactions) and starts again the next day', async () => {
    const day1 = new Date('2026-12-02T10:00:00Z');
    let total = 0;
    for (let i = 0; i < 6; i++) {
      total += await give(`d1-${i}`, 'a', '👍', day1);
      total += await give(`d1-${i}`, 'a', '😂', day1);
    }
    expect(total).toBe(2);
    expect(await give('d2-0', 'a', '👍', new Date('2026-12-03T10:00:00Z'))).toBe(0.25);
  });

  it('pays only what is left of the daily cap', async () => {
    t.cfg.hearts.maxReactionGivenPointsPerDay = 0.6;
    try {
      const now = new Date('2026-12-04T10:00:00Z');
      expect(await give('p1', 'z', '👍', now)).toBe(0.25);
      expect(await give('p1', 'z', '😂', now)).toBe(0.25);
      expect(await give('p2', 'z', '👍', now)).toBe(0.1);
      expect(await give('p3', 'z', '👍', now)).toBe(0);
    } finally {
      t.cfg.hearts.maxReactionGivenPointsPerDay = 2;
    }
  });
});

describe('viral meme tiers', () => {
  it('pays each tier once, in any order, independent of approval', () => {
    expect(tiersToPay([5, 10], 4, new Set())).toEqual([]);
    expect(tiersToPay([5, 10], 5, new Set())).toEqual([0]);
    expect(tiersToPay([5, 10], 12, new Set())).toEqual([0, 1]);
    expect(tiersToPay([5, 10], 12, new Set([0]))).toEqual([1]);
    expect(tiersToPay([5, 10], 12, new Set([0, 1]))).toEqual([]);
  });

  it('uses one reward slot per tier', () => {
    expect(viralKind(0)).toBe('MEME_VIRAL_1');
    expect(viralKind(1)).toBe('MEME_VIRAL_2');
  });
});

describe('staff picks (♦️ / ♣️ outside memes and feedback forums)', () => {
  beforeEach(async () => {
    await prisma.rewardedMessage.deleteMany({});
  });

  it('pays each post once, whichever staff member or suit reacts', async () => {
    expect(await claimRewardSlot('p1', 'STAFF_PICK', 'author', 1)).toBe(true);
    expect(await claimRewardSlot('p1', 'STAFF_PICK', 'author', 1)).toBe(false);
  });
});
