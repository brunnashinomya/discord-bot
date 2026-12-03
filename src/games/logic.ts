/**
 * Pure game logic (no Discord, no database). Every function takes an Rng so tests can make
 * outcomes deterministic and check the odds with Monte Carlo runs.
 */
import { card } from '../cards/deck.js';
import { cryptoRng, pick, shuffle, type Rng } from '../util/random.js';

/** What a play is worth in ♠ spade points. `instant` = worth a full spade card. */
export interface GameReward {
  points: number;
  instant: boolean;
}
export const NO_REWARD: GameReward = { points: 0, instant: false };
export const ONE_POINT: GameReward = { points: 1, instant: false };
export const TWO_POINTS: GameReward = { points: 2, instant: false };
export const INSTANT: GameReward = { points: 0, instant: true };

// ---------------------------------------------------------------- Roulette (European, 0–36)
export const RED_NUMBERS: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const ROULETTE_BETS = ['red', 'black', 'odd', 'even', 'low', 'high'] as const;
export type RouletteBet = (typeof ROULETTE_BETS)[number] | number;

export function parseRouletteBet(input: string): RouletteBet | null {
  const s = input.trim().toLowerCase();
  if ((ROULETTE_BETS as readonly string[]).includes(s)) return s as RouletteBet;
  if (/^\d{1,2}$/.test(s) && Number(s) <= 36) return Number(s);
  return null;
}

export const rouletteColor = (n: number): 'green' | 'red' | 'black' => (n === 0 ? 'green' : RED_NUMBERS.has(n) ? 'red' : 'black');

export function rouletteWins(bet: RouletteBet, n: number): boolean {
  if (typeof bet === 'number') return bet === n;
  if (n === 0) return false;
  switch (bet) {
    case 'red':
      return RED_NUMBERS.has(n);
    case 'black':
      return !RED_NUMBERS.has(n);
    case 'odd':
      return n % 2 === 1;
    case 'even':
      return n % 2 === 0;
    case 'low':
      return n <= 18;
    case 'high':
      return n >= 19;
  }
}

export function playRoulette(bet: RouletteBet, rng: Rng = cryptoRng) {
  const n = rng(0, 36);
  const win = rouletteWins(bet, n);
  const reward = !win ? NO_REWARD : typeof bet === 'number' ? INSTANT : ONE_POINT;
  return { n, color: rouletteColor(n), win, reward, odds: typeof bet === 'number' ? '1/37 (2.7%)' : '18/37 (48.6%)' };
}

// ---------------------------------------------------------------- Rock paper scissors
export const RPS = ['rock', 'paper', 'scissors'] as const;
export type RpsChoice = (typeof RPS)[number];
export const RPS_EMOJI: Record<RpsChoice, string> = { rock: '🪨', paper: '📄', scissors: '✂️' };

export function playRps(player: RpsChoice, rng: Rng = cryptoRng) {
  const bot = pick(RPS, rng);
  const beats: Record<RpsChoice, RpsChoice> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const outcome: 'win' | 'lose' | 'tie' = player === bot ? 'tie' : beats[player] === bot ? 'win' : 'lose';
  return { bot, outcome, reward: outcome === 'win' ? ONE_POINT : NO_REWARD };
}

// ---------------------------------------------------------------- Coin flip
export const COIN = ['heads', 'tails'] as const;
export type CoinSide = (typeof COIN)[number];

export function playCoinflip(call: CoinSide, rng: Rng = cryptoRng) {
  const side = pick(COIN, rng);
  return { side, win: side === call, reward: side === call ? ONE_POINT : NO_REWARD };
}

// ---------------------------------------------------------------- Slots (3 reels × 6 symbols)
/** The fox (Flush.io's mascot) is the jackpot symbol. */
export const SLOT_SYMBOLS = ['🍒', '🍋', '🔔', '⭐', '💎', '🦊'] as const;
export const SLOT_JACKPOT = '🦊';

export function playSlots(rng: Rng = cryptoRng) {
  const reels = [pick(SLOT_SYMBOLS, rng), pick(SLOT_SYMBOLS, rng), pick(SLOT_SYMBOLS, rng)];
  const distinct = new Set(reels).size;
  let outcome: 'jackpot' | 'triple' | 'pair' | 'none';
  if (distinct === 1) outcome = reels[0] === SLOT_JACKPOT ? 'jackpot' : 'triple';
  else if (distinct === 2) outcome = 'pair';
  else outcome = 'none';
  const reward = { jackpot: INSTANT, triple: TWO_POINTS, pair: ONE_POINT, none: NO_REWARD }[outcome];
  return { reels, outcome, reward };
}

// ---------------------------------------------------------------- High card
/** Each side draws one card; ties on rank are redrawn. Returns the final pair and winner. */
export function playHighCard(rng: Rng = cryptoRng) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const [a, b] = shuffle(Array.from({ length: 52 }, (_, i) => i + 1), rng) as [number, number];
    const va = card(a).value;
    const vb = card(b).value;
    if (va !== vb) return { a, b, winner: va > vb ? ('a' as const) : ('b' as const), redraws: attempt };
  }
  return { a: 1, b: 2, winner: 'a' as const, redraws: 20 }; // practically unreachable
}

// ---------------------------------------------------------------- Blackjack
export interface BlackjackState {
  deck: number[];
  player: number[];
  dealer: number[];
  done: boolean;
  result?: 'blackjack' | 'win' | 'push' | 'lose';
}

const bjValue = (id: number) => {
  const v = card(id).value;
  return v === 14 ? 11 : Math.min(v, 10);
};

export function handTotal(ids: number[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const id of ids) {
    total += bjValue(id);
    if (card(id).value === 14) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

const isBlackjack = (ids: number[]) => ids.length === 2 && handTotal(ids).total === 21;

export function newBlackjack(rng: Rng = cryptoRng): BlackjackState {
  const deck = shuffle(Array.from({ length: 52 }, (_, i) => i + 1), rng);
  const s: BlackjackState = { deck, player: [], dealer: [], done: false };
  s.player.push(deck.pop()!);
  s.dealer.push(deck.pop()!);
  s.player.push(deck.pop()!);
  s.dealer.push(deck.pop()!);
  if (isBlackjack(s.player) || isBlackjack(s.dealer)) {
    s.done = true;
    s.result = isBlackjack(s.player) ? (isBlackjack(s.dealer) ? 'push' : 'blackjack') : 'lose';
  }
  return s;
}

export function blackjackHit(s: BlackjackState): BlackjackState {
  if (s.done) return s;
  s.player.push(s.deck.pop()!);
  const t = handTotal(s.player).total;
  if (t > 21) {
    s.done = true;
    s.result = 'lose';
  } else if (t === 21) {
    return blackjackStand(s);
  }
  return s;
}

/** Dealer draws to 17 (stands on soft 17), then hands are compared. */
export function blackjackStand(s: BlackjackState): BlackjackState {
  if (s.done) return s;
  while (handTotal(s.dealer).total < 17) s.dealer.push(s.deck.pop()!);
  const p = handTotal(s.player).total;
  const d = handTotal(s.dealer).total;
  s.done = true;
  s.result = d > 21 || p > d ? 'win' : p === d ? 'push' : 'lose';
  return s;
}

export function blackjackReward(result: BlackjackState['result']): GameReward {
  if (result === 'blackjack') return TWO_POINTS;
  if (result === 'win') return ONE_POINT;
  return NO_REWARD;
}

/** Simple strategy used by the odds test: hit below 17 (or soft 17). */
export function simulateBlackjack(rng: Rng): BlackjackState['result'] {
  const s = newBlackjack(rng);
  while (!s.done) {
    const { total, soft } = handTotal(s.player);
    if (total < 17 || (total === 17 && soft)) blackjackHit(s);
    else blackjackStand(s);
  }
  return s.result;
}
