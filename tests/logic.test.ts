import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSlashJson } from '../src/bot/commands.js';
import { shouldAutoDrop } from '../src/cards/drops.js';
import { ALL_COMMANDS, commandMap } from '../src/commands/index.js';
import { parseGameConfig, setGameConfig } from '../src/config/game.js';
import { applyPoints } from '../src/economy/ledger.js';
import { fingerprint, normalizeForHearts, qualifies } from '../src/economy/hearts.js';
import { chunkText, defaultRulesTemplate, fillPlaceholders } from '../src/economy/rulesText.js';
import { percentile } from '../src/economy/stats.js';
import { UTF8_BOM, csvCell, toCsv } from '../src/export/csv.js';
import {
  handTotal,
  parseRouletteBet,
  playCoinflip,
  playRoulette,
  playRps,
  playSlots,
  rouletteWins,
  simulateBlackjack,
} from '../src/games/logic.js';
import { maskEmail, normalizeEmail } from '../src/members/registration.js';
import { rankAllTime } from '../src/seasons/service.js';
import { emojiMatches } from '../src/util/emoji.js';
import { cryptoRng } from '../src/util/random.js';
import { dayKey, msUntilNextDay, weekKey } from '../src/util/time.js';

const cfg = parseGameConfig(readFileSync('config/game.yml', 'utf8'));
setGameConfig(cfg);

describe('config', () => {
  it('the shipped game.yml is valid', () => {
    expect(cfg.prefix).toBe('!');
    expect(cfg.leaderboard.minUniqueCards).toBe(5);
  });
  it('rejects invalid values', () => {
    expect(() => parseGameConfig('drops:\n  chancePerMessage: 3\n')).toThrow(/chancePerMessage/);
  });
});

describe('applyPoints', () => {
  const caps = { pointsPerCard: 30, maxCardsPerDay: 2 };
  const empty = { points: 0, dayKey: '', dailyCards: 0, weekKey: '', weeklyCards: 0 };

  it('converts points into cards', () => {
    const r = applyPoints({ ...empty, points: 29 }, 1, caps, 'd1', 'w1');
    expect(r.cards).toBe(1);
    expect(r.state.points).toBe(0);
  });
  it('handles half points', () => {
    let s = empty;
    let cards = 0;
    for (let i = 0; i < 60; i++) {
      const r = applyPoints(s, 0.5, caps, 'd1', 'w1');
      s = r.state;
      cards += r.cards;
    }
    expect(cards).toBe(1);
    expect(s.points).toBe(0);
  });
  it('caps per day and holds one card worth of points', () => {
    const r = applyPoints(empty, 200, caps, 'd1', 'w1');
    expect(r.cards).toBe(2);
    expect(r.capped).toBe(true);
    expect(r.state.points).toBe(30);
    const next = applyPoints(r.state, 1, caps, 'd2', 'w1');
    expect(next.cards).toBe(1);
  });
  it('pays the one held card when the limit resets, without new points', () => {
    const weekly = { pointsPerCard: 1, maxCardsPerWeek: 3 };
    const r = applyPoints(empty, 5, weekly, 'd1', 'w1');
    expect(r.cards).toBe(3);
    expect(r.state.points).toBe(1); // 5th approval lost: only one card waits
    expect(applyPoints(r.state, 0, weekly, 'd2', 'w1').cards).toBe(0); // same week
    expect(applyPoints(r.state, 0, weekly, 'd8', 'w2').cards).toBe(1);
  });
  it('knows how long until midnight in the time zone', () => {
    expect(msUntilNextDay(new Date('2026-12-04T23:59:00Z'), 'UTC')).toBe(60_000);
    expect(msUntilNextDay(new Date('2026-12-04T00:00:00Z'), 'UTC')).toBe(86_400_000);
  });
  it('caps per week', () => {
    const weekly = { pointsPerCard: 1, maxCardsPerWeek: 3 };
    let s = empty;
    let total = 0;
    for (let d = 0; d < 5; d++) {
      const r = applyPoints(s, 1, weekly, `d${d}`, 'w1');
      s = r.state;
      total += r.cards;
    }
    expect(total).toBe(3);
    expect(applyPoints(s, 1, weekly, 'd9', 'w2').cards).toBe(2); // banked one + new one
  });
});

describe('hearts rules', () => {
  it('normalizes and qualifies messages', () => {
    expect(normalizeForHearts('Hello <@123456789012345678> look https://x.com <:pog:123456789012345678>!!')).toBe('hello look');
    expect(qualifies('ok', cfg.hearts).ok).toBe(false);
    expect(qualifies('this is a real sentence about poker hands', cfg.hearts).ok).toBe(true);
    expect(qualifies('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', cfg.hearts).ok).toBe(false); // one word
  });
  it('detects repeated messages regardless of case and punctuation', () => {
    expect(fingerprint(normalizeForHearts('Nice hand, well played!'))).toBe(
      fingerprint(normalizeForHearts('nice hand well played')),
    );
  });
});

describe('drops', () => {
  const dcfg = { minMessagesBetweenDrops: 25, cooldownMinutes: 20, maxDropsPerHour: 2, chancePerMessage: 0.15 };
  it('needs enough messages, cooldown and luck', () => {
    const now = 10_000_000;
    expect(shouldAutoDrop({ messagesSince: 10, lastDropAt: 0, recent: [] }, now, 0, dcfg)).toBe(false);
    expect(shouldAutoDrop({ messagesSince: 30, lastDropAt: now - 60_000, recent: [] }, now, 0, dcfg)).toBe(false);
    expect(shouldAutoDrop({ messagesSince: 30, lastDropAt: 0, recent: [] }, now, 0.5, dcfg)).toBe(false);
    expect(shouldAutoDrop({ messagesSince: 30, lastDropAt: 0, recent: [] }, now, 0.1, dcfg)).toBe(true);
    expect(shouldAutoDrop({ messagesSince: 30, lastDropAt: 0, recent: [now - 1000, now - 2000] }, now, 0.1, dcfg)).toBe(false);
  });
});

describe('games odds (Monte Carlo, 40k runs)', () => {
  const N = 40_000;
  const rate = (f: () => boolean) => {
    let w = 0;
    for (let i = 0; i < N; i++) if (f()) w++;
    return w / N;
  };
  it('roulette colour ≈ 48.6%, number ≈ 2.7%', () => {
    expect(rate(() => playRoulette('red', cryptoRng).win)).toBeCloseTo(18 / 37, 1);
    expect(rate(() => playRoulette(7, cryptoRng).win)).toBeCloseTo(1 / 37, 1);
  });
  it('rps win ≈ 1/3, coinflip ≈ 1/2', () => {
    expect(rate(() => playRps('rock').outcome === 'win')).toBeCloseTo(1 / 3, 1);
    expect(rate(() => playCoinflip('heads').win)).toBeCloseTo(0.5, 1);
  });
  it('slots pair ≈ 41.7%, triple+jackpot ≈ 2.8%', () => {
    expect(rate(() => playSlots().outcome === 'pair')).toBeCloseTo(90 / 216, 1);
    expect(rate(() => ['triple', 'jackpot'].includes(playSlots().outcome))).toBeCloseTo(6 / 216, 1);
  });
  it('blackjack wins ≈ 40–48% with a simple strategy', () => {
    const w = rate(() => ['win', 'blackjack'].includes(simulateBlackjack(cryptoRng) ?? ''));
    expect(w).toBeGreaterThan(0.38);
    expect(w).toBeLessThan(0.48);
  });
  it('roulette bets and blackjack totals', () => {
    expect(parseRouletteBet('RED')).toBe('red');
    expect(parseRouletteBet('36')).toBe(36);
    expect(parseRouletteBet('37')).toBeNull();
    expect(rouletteWins('red', 0)).toBe(false);
    expect(rouletteWins('even', 0)).toBe(false);
    expect(handTotal([1, 13])).toEqual({ total: 21, soft: true }); // A♠ K♠
    expect(handTotal([1, 14, 9]).total).toBe(21); // A A 9
  });
});

describe('helpers', () => {
  it('csv escapes formulas, quotes and separators', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a;b', ';')).toBe('"a;b"');
    expect(toCsv(['x'], [[1]]).startsWith(`${UTF8_BOM}x\r\n1`)).toBe(true);
    expect(UTF8_BOM.charCodeAt(0)).toBe(0xfeff);
  });
  it('emails are validated, normalized and masked', () => {
    expect(normalizeEmail('  Bruno@Example.COM ')).toBe('bruno@example.com');
    expect(normalizeEmail('nope')).toBeNull();
    expect(normalizeEmail('a@b')).toBeNull();
    expect(maskEmail('bruno@example.com')).toBe('b****@example.com');
  });
  it('emoji matching tolerates variation selectors', () => {
    expect(emojiMatches({ name: '♦️', id: null }, '♦️')).toBe(true);
    expect(emojiMatches({ name: '♦', id: null }, '♦️')).toBe(true);
    expect(emojiMatches({ name: 'diamond', id: '123456789012345678' }, '<:diamond:123456789012345678>')).toBe(true);
    expect(emojiMatches({ name: '♣️', id: null }, '♦️')).toBe(false);
  });
  it('day and ISO week keys', () => {
    const d = new Date('2026-11-27T02:00:00Z');
    expect(dayKey(d, 'UTC')).toBe('2026-11-27');
    expect(dayKey(d, 'America/Sao_Paulo')).toBe('2026-11-26');
    expect(weekKey(new Date('2026-01-01T12:00:00Z'), 'UTC')).toBe('2026-W01');
    expect(weekKey(new Date('2027-01-01T12:00:00Z'), 'UTC')).toBe('2026-W53');
  });
  it('percentile', () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([], 0.5)).toBe(0);
  });
  it('rules template placeholders are all known', () => {
    const filled = fillPlaceholders(defaultRulesTemplate(), cfg);
    expect(filled).not.toMatch(/\{[\w.]+\}/);
    expect(filled).toContain(`${cfg.hearts.pointsPerCard} pts = 1 ♥ card`);
    expect(chunkText('a\n'.repeat(5000), 4000).every((c) => c.length <= 4000)).toBe(true);
  });
  it('all-time ranking ties go to the earliest', () => {
    const base = { totalCardsReceived: 5, distinctCardsEver: 5, interactions: 1, interactionsAt: null, distinctCardsAt: null };
    const rows = rankAllTime(
      [
        { ...base, memberId: 'late', displayName: 'late', totalCardsAt: new Date(2000) },
        { ...base, memberId: 'early', displayName: 'early', totalCardsAt: new Date(1000) },
      ],
      'cards',
      10,
    );
    expect(rows.map((r) => r.memberId)).toEqual(['early', 'late']);
  });
});

describe('commands', () => {
  it('have unique names/aliases and valid slash definitions', () => {
    expect(() => commandMap()).not.toThrow();
    for (const c of ALL_COMMANDS) {
      const json = buildSlashJson(c);
      expect(json.name).toMatch(/^[a-z0-9-]{1,32}$/);
      expect(json.description.length).toBeLessThanOrEqual(100);
    }
  });
});
