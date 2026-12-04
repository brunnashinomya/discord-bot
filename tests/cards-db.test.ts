import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { claimDropAtomic } from '../src/cards/drops.js';
import { currentSeason, grantCard, pickRewardCard, recordInteraction } from '../src/cards/service.js';
import { cardIdsOfSuit, parseCardRef } from '../src/cards/deck.js';
import type { Db } from '../src/db/prisma.js';
import { awardPoints } from '../src/economy/ledger.js';
import { membersWithPayableCards } from '../src/economy/heldCards.js';
import { buildPlayersCsv } from '../src/export/csv.js';
import { allTimeLeaderboard, resetMember, resetSeason, seasonLeaderboard } from '../src/seasons/service.js';
import { member, setupTestDb } from './helpers/testDb.js';

let t: ReturnType<typeof setupTestDb>;
let prisma: Db;

beforeAll(() => {
  t = setupTestDb();
  prisma = t.prisma;
});
afterAll(async () => t.cleanup());

async function wipe() {
  for (const table of [
    'cardOwnership',
    'cardEvent',
    'drop',
    'memberStats',
    'pointLedger',
    'seasonSnapshot',
    'allTimeStats',
    'allTimeCardSeen',
    'member',
    'season',
  ] as const) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (prisma[table] as any).deleteMany({});
  }
}
beforeEach(wipe);

const give = (id: string, ...cards: string[]) =>
  cards.reduce<Promise<unknown>>(
    (p, c) => p.then(() => grantCard({ member: member(id), cardId: parseCardRef(c)!, source: 'MOD_GIVE' })),
    Promise.resolve(),
  );

describe('grantCard', () => {
  it('tracks unique cards, duplicates, best hand and all-time stats', async () => {
    await give('1', 'AS', 'KS', 'QS', 'JS');
    let stats = await prisma.memberStats.findUnique({ where: { memberId: '1' } });
    expect(stats?.uniqueCount).toBe(4);
    expect(stats?.bestHandScore).toBe(0);

    const r = await grantCard({ member: member('1'), cardId: parseCardRef('10S')!, source: 'DROP' });
    expect(r.isNew).toBe(true);
    expect(r.handImproved).toBe(true);
    expect(r.bestHandLabel).toBe('Royal Flush');

    const dup = await grantCard({ member: member('1'), cardId: parseCardRef('AS')!, source: 'DROP' });
    expect(dup.isNew).toBe(false);
    expect(dup.count).toBe(2);

    stats = await prisma.memberStats.findUnique({ where: { memberId: '1' } });
    expect(stats?.uniqueCount).toBe(5);
    expect(stats?.totalCount).toBe(6);
    const all = await prisma.allTimeStats.findUnique({ where: { memberId: '1' } });
    expect(all?.totalCardsReceived).toBe(6);
    expect(all?.distinctCardsEver).toBe(5);
    expect(await prisma.cardEvent.count()).toBe(6);
  });

  it('prefers missing cards for suit rewards', async () => {
    const hearts = cardIdsOfSuit('hearts');
    for (const id of hearts.slice(0, 12)) await grantCard({ member: member('2'), cardId: id, source: 'HEARTS' });
    const next = await pickRewardCard('2', { suit: 'hearts', preferMissing: true });
    expect(next).toBe(hearts[12]);
  });
});

describe('drops', () => {
  it('only one of many simultaneous claims wins', async () => {
    const season = await currentSeason();
    const drop = await prisma.drop.create({
      data: {
        seasonId: season.id,
        channelId: 'c',
        messageId: 'm1',
        cardId: 1,
        spawnedBy: 'MOD',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => claimDropAtomic(drop.id, `u${i}`)));
    expect(results.filter(Boolean)).toHaveLength(1);
    const after = await prisma.drop.findUnique({ where: { id: drop.id } });
    expect(after?.status).toBe('CLAIMED');
  });

  it('cannot claim an expired drop', async () => {
    const season = await currentSeason();
    const drop = await prisma.drop.create({
      data: {
        seasonId: season.id,
        channelId: 'c',
        messageId: 'm2',
        cardId: 1,
        spawnedBy: 'AUTO',
        expiresAt: new Date(Date.now() - 1),
      },
    });
    expect(await claimDropAtomic(drop.id, 'u1')).toBe(false);
  });
});

describe('leaderboards', () => {
  it('ranks by best hand, then card count, then who got there first', async () => {
    await give('a', '2S', '2H', '7D', '9C', 'JC'); // pair of twos
    await give('b', 'KS', 'KH', '7S', '9H', 'JH'); // pair of kings
    await give('c', '3S', '3H', '3D', '9D', 'JD'); // three of a kind
    await give('d', 'KD', 'KC', '7H', '9S', 'JS', '4C'); // pair of kings, 6 cards (more cards than b)
    await give('e', 'AS', 'KS'); // < 5 cards: hidden
    const rows = await seasonLeaderboard(20, 5);
    expect(rows.map((r) => r.memberId)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('leaves staff off the season and all-time boards', async () => {
    await give('member', '2S', '2H', '7D', '9C', 'JC');
    await give('staff', '3S', '3H', '3D', '9D', 'JD');
    const staff = new Set(['staff']);
    expect((await seasonLeaderboard(20, 5, staff)).map((r) => r.memberId)).toEqual(['member']);
    expect((await allTimeLeaderboard('cards', 20, 5, staff)).map((r) => r.memberId)).not.toContain('staff');
    expect((await allTimeLeaderboard('cards', 20, 5)).map((r) => r.memberId)).toContain('staff');
  });

  it('breaks exact ties by the earliest time', async () => {
    await give('late', '2S', '2H', '7D', '9C', 'JC');
    await prisma.memberStats.update({ where: { memberId: 'late' }, data: { uniqueCountAt: new Date('2030-01-02') } });
    await give('early', '2D', '2C', '7S', '9H', 'JH');
    await prisma.memberStats.update({ where: { memberId: 'early' }, data: { uniqueCountAt: new Date('2030-01-01') } });
    const rows = await seasonLeaderboard(20, 5);
    expect(rows.map((r) => r.memberId)).toEqual(['early', 'late']);
  });
});

describe('season reset', () => {
  it('keeps staff out of the Hall of Fame', async () => {
    await give('fan', '2S', '2H', '7D', '9C', 'JC');
    await give('boss', 'AS', 'KS', 'QS', 'JS', '10S');
    const summary = await resetSeason('mod', 20, 5, new Set(['boss']));
    expect(summary.snapshot.map((r) => r.memberId)).toEqual(['fan']);
  });

  it('clears season data, keeps all-time data and writes the Hall of Fame', async () => {
    await give('1', 'AS', 'KS', 'QS', 'JS', '10S', 'AS');
    await recordInteraction(member('1'), 'dropsClaimed');
    const before = await currentSeason();

    const summary = await resetSeason('mod', 20, 5);
    expect(summary.closedSeason).toBe(before.number);
    expect(summary.newSeason).toBe(before.number + 1);
    expect(summary.cardsRemoved).toBe(6);
    expect(summary.snapshot[0]?.bestHandLabel).toBe('Royal Flush');

    expect(await prisma.cardOwnership.count()).toBe(0);
    expect(await prisma.memberStats.count()).toBe(0);
    expect((await currentSeason()).number).toBe(before.number + 1);
    expect(await prisma.seasonSnapshot.count()).toBe(1);

    const all = await prisma.allTimeStats.findUnique({ where: { memberId: '1' } });
    expect(all?.totalCardsReceived).toBe(6);
    expect(all?.distinctCardsEver).toBe(5);
    expect(all?.interactions).toBe(1);

    // Receiving a reset card again must not raise all-time variety.
    await give('1', 'AS');
    const again = await prisma.allTimeStats.findUnique({ where: { memberId: '1' } });
    expect(again?.distinctCardsEver).toBe(5);
    expect(again?.totalCardsReceived).toBe(7);
  });

  it('can reset a single member without a new season', async () => {
    await give('x', 'AS', 'KS');
    await give('y', 'AH');
    const season = await currentSeason();
    const { cardsRemoved } = await resetMember('x');
    expect(cardsRemoved).toBe(2);
    expect(await prisma.cardOwnership.count({ where: { memberId: 'x' } })).toBe(0);
    expect(await prisma.cardOwnership.count({ where: { memberId: 'y' } })).toBe(1);
    expect((await currentSeason()).number).toBe(season.number);
  });

  it('all-time leaderboard sorts by cards, variety and interactions', async () => {
    await give('p', 'AS', 'AS', 'AS', 'AS', 'AS'); // 5 cards, variety 1
    await give('q', 'AS', 'KS', 'QS', 'JS'); // 4 cards, variety 4
    await give('q', '10S'); // 5 cards, variety 5
    await give('r', '2S', '3S', '4S', '5S', '6S', '7S'); // 6 cards, variety 6
    await recordInteraction(member('p'), 'qualifyingMessages');
    await recordInteraction(member('p'), 'gamesPlayed');
    expect((await allTimeLeaderboard('cards', 20, 5)).map((r) => r.memberId)).toEqual(['r', 'q', 'p']);
    expect((await allTimeLeaderboard('variety', 20, 5)).map((r) => r.memberId)).toEqual(['r', 'q', 'p']);
    expect((await allTimeLeaderboard('interactions', 20, 5)).map((r) => r.memberId)).toEqual(['p']);
  });
});

describe('economy (database)', () => {
  it('awards suit cards when points reach the threshold, respecting the daily cap', async () => {
    // game.yml: ♦ 3 pts per card, 1 per day; over the limit one card's worth (3 pts) waits.
    let res = await awardPoints(member('z'), 'diamonds', 2);
    expect(res.granted).toHaveLength(0);
    res = await awardPoints(member('z'), 'diamonds', 2);
    expect(res.granted).toHaveLength(1);
    expect(res.granted[0]!.card.suit).toBe('diamonds');
    res = await awardPoints(member('z'), 'diamonds', 10);
    expect(res.granted).toHaveLength(0);
    expect(res.capped).toBe(true);
    expect(res.balance).toBe(3);
  });

  it('finds held cards to pay automatically once the limit resets', async () => {
    await awardPoints(member('h'), 'clubs', 5); // ♣: 3 per week, 1 held, 1 lost
    expect(await membersWithPayableCards('clubs')).not.toContain('h');
    const nextWeek = new Date(Date.now() + 7 * 86_400_000);
    expect(await membersWithPayableCards('clubs', nextWeek)).toContain('h');
  });
});

describe('players CSV', () => {
  it('exports only registered members', async () => {
    await prisma.member.create({
      data: { id: '1', username: 'ana', displayName: 'Ana', email: 'ana@x.com', registeredAt: new Date() },
    });
    await prisma.member.create({ data: { id: '2', username: 'bob', displayName: '=HYPERLINK("x")' } });
    await prisma.member.create({
      data: { id: '3', username: 'eve', displayName: '=cmd', email: 'eve@x.com', registeredAt: new Date() },
    });
    const { csv, count } = await buildPlayersCsv();
    expect(count).toBe(2);
    expect(csv).toContain('ana@x.com');
    expect(csv).not.toContain('bob');
    expect(csv).toContain("'=cmd");
  });
});
