import { currentSeason } from '../cards/service.js';
import { db } from '../db/prisma.js';

export interface SeasonRow {
  memberId: string;
  displayName: string;
  bestHandScore: number;
  bestHandLabel: string;
  uniqueCount: number;
  /** When the member reached this state (last new unique card). Earlier wins ties. */
  achievedAt: Date;
}

/** Leaderboard order: best hand, then unique cards, then who got there first. */
export function compareSeasonRows(a: SeasonRow, b: SeasonRow): number {
  return b.bestHandScore - a.bestHandScore || b.uniqueCount - a.uniqueCount || a.achievedAt.getTime() - b.achievedAt.getTime();
}

/** `exclude`: member ids left off the board (staff). */
export async function seasonLeaderboard(
  limit: number,
  minUniqueCards: number,
  exclude: ReadonlySet<string> = new Set(),
): Promise<SeasonRow[]> {
  const rows = await db().memberStats.findMany({
    where: { uniqueCount: { gte: Math.max(minUniqueCards, 5) }, bestHandScore: { gt: 0 } },
    include: { member: true },
  });
  return rows
    .filter((r) => !exclude.has(r.memberId))
    .map((r) => ({
      memberId: r.memberId,
      displayName: r.member.displayName,
      bestHandScore: r.bestHandScore,
      bestHandLabel: r.bestHandLabel ?? '—',
      uniqueCount: r.uniqueCount,
      achievedAt: r.uniqueCountAt ?? r.bestHandAt ?? new Date(0),
    }))
    .sort(compareSeasonRows)
    .slice(0, limit);
}

export const ALL_TIME_SORTS = ['cards', 'variety', 'interactions'] as const;
export type AllTimeSort = (typeof ALL_TIME_SORTS)[number];

export interface AllTimeRow {
  memberId: string;
  displayName: string;
  totalCards: number;
  variety: number;
  interactions: number;
  /** Timestamp for the metric being sorted (when it was last increased). */
  achievedAt: Date;
}

interface RawAllTime {
  memberId: string;
  displayName: string;
  totalCardsReceived: number;
  totalCardsAt: Date | null;
  distinctCardsEver: number;
  distinctCardsAt: Date | null;
  interactions: number;
  interactionsAt: Date | null;
}

export function rankAllTime(rows: RawAllTime[], sort: AllTimeSort, limit: number): AllTimeRow[] {
  const at = (d: Date | null) => d ?? new Date(0);
  const mapped = rows.map((r) => ({
    memberId: r.memberId,
    displayName: r.displayName,
    totalCards: r.totalCardsReceived,
    variety: r.distinctCardsEver,
    interactions: r.interactions,
    achievedAt: sort === 'cards' ? at(r.totalCardsAt) : sort === 'variety' ? at(r.distinctCardsAt) : at(r.interactionsAt),
  }));
  const cmp: Record<AllTimeSort, (a: AllTimeRow, b: AllTimeRow) => number> = {
    cards: (a, b) => b.totalCards - a.totalCards || b.variety - a.variety || +a.achievedAt - +b.achievedAt,
    variety: (a, b) => b.variety - a.variety || b.totalCards - a.totalCards || +a.achievedAt - +b.achievedAt,
    interactions: (a, b) => b.interactions - a.interactions || +a.achievedAt - +b.achievedAt,
  };
  return mapped.sort(cmp[sort]).slice(0, limit);
}

export async function allTimeLeaderboard(
  sort: AllTimeSort,
  limit: number,
  minTotalCards: number,
  exclude: ReadonlySet<string> = new Set(),
) {
  const rows = await db().allTimeStats.findMany({
    where: sort === 'interactions' ? { interactions: { gt: 0 } } : { totalCardsReceived: { gte: minTotalCards } },
    include: { member: true },
  });
  return rankAllTime(
    rows.filter((r) => !exclude.has(r.memberId)).map((r) => ({ ...r, displayName: r.member.displayName })),
    sort,
    limit,
  );
}

export interface ResetSummary {
  closedSeason: number;
  newSeason: number;
  membersAffected: number;
  cardsRemoved: number;
  snapshot: SeasonRow[];
}

/** Numbers shown in the confirmation warning before a reset. */
export async function resetPreview(memberId?: string) {
  const where = memberId ? { memberId } : {};
  const [members, cards, season] = await Promise.all([
    db().memberStats.count({ where: { ...where, uniqueCount: { gt: 0 } } }),
    db().cardOwnership.aggregate({ where, _sum: { count: true } }),
    currentSeason(),
  ]);
  return { members, cards: cards._sum.count ?? 0, seasonNumber: season.number };
}

/**
 * Closes the current season: stores the top N in SeasonSnapshot (Hall of Fame), opens the next
 * season and clears every season collection. All-time stats and the card history are kept.
 * `exclude`: member ids kept out of the Hall of Fame (staff).
 */
export async function resetSeason(
  byModId: string,
  snapshotSize: number,
  minUniqueCards: number,
  exclude: ReadonlySet<string> = new Set(),
): Promise<ResetSummary> {
  const snapshot = await seasonLeaderboard(snapshotSize, minUniqueCards, exclude);
  return db().$transaction(async (tx) => {
    const season = await currentSeason(tx);
    const cards = await tx.cardOwnership.aggregate({ _sum: { count: true } });
    const members = await tx.memberStats.count({ where: { uniqueCount: { gt: 0 } } });

    for (const [i, row] of snapshot.entries()) {
      await tx.seasonSnapshot.create({
        data: {
          seasonId: season.id,
          rank: i + 1,
          memberId: row.memberId,
          displayName: row.displayName,
          bestHandLabel: row.bestHandLabel,
          bestHandScore: row.bestHandScore,
          uniqueCount: row.uniqueCount,
          achievedAt: row.achievedAt,
        },
      });
    }
    await tx.season.update({ where: { id: season.id }, data: { endedAt: new Date(), resetById: byModId } });
    const next = await tx.season.create({ data: { number: season.number + 1 } });

    await tx.cardOwnership.deleteMany({});
    await tx.memberStats.deleteMany({});
    await tx.pointLedger.updateMany({ data: { points: 0 } });
    await tx.drop.updateMany({ where: { status: 'OPEN' }, data: { status: 'EXPIRED' } });

    return {
      closedSeason: season.number,
      newSeason: next.number,
      membersAffected: members,
      cardsRemoved: cards._sum.count ?? 0,
      snapshot,
    };
  });
}

/** Clears one member's season collection without starting a new season. */
export async function resetMember(memberId: string): Promise<{ cardsRemoved: number }> {
  return db().$transaction(async (tx) => {
    const cards = await tx.cardOwnership.aggregate({ where: { memberId }, _sum: { count: true } });
    await tx.cardOwnership.deleteMany({ where: { memberId } });
    await tx.memberStats.deleteMany({ where: { memberId } });
    await tx.pointLedger.updateMany({ where: { memberId }, data: { points: 0 } });
    return { cardsRemoved: cards._sum.count ?? 0 };
  });
}

export async function hallOfFame(seasonNumber?: number) {
  if (seasonNumber !== undefined) {
    const season = await db().season.findUnique({
      where: { number: seasonNumber },
      include: { snapshots: { orderBy: { rank: 'asc' } } },
    });
    return season ? [season] : [];
  }
  return db().season.findMany({
    where: { endedAt: { not: null } },
    orderBy: { number: 'desc' },
    take: 6,
    include: { snapshots: { orderBy: { rank: 'asc' }, take: 3 } },
  });
}

export async function memberProfile(memberId: string) {
  const [member, stats, allTime, placements, season] = await Promise.all([
    db().member.findUnique({ where: { id: memberId } }),
    db().memberStats.findUnique({ where: { memberId } }),
    db().allTimeStats.findUnique({ where: { memberId } }),
    db().seasonSnapshot.findMany({ where: { memberId }, include: { season: true }, orderBy: { seasonId: 'desc' } }),
    currentSeason(),
  ]);
  return { member, stats, allTime, placements, season };
}
