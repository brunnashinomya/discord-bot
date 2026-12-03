import { describe, expect, it } from 'vitest';
import { SLOT_SYMBOLS } from '../src/games/logic.js';
import { WHEEL_ORDER, renderBlackjack, renderCoin, renderHighCard, renderRoulette, renderSlots } from '../src/render/gameImages.js';

const isPng = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

describe('game images', () => {
  it('renders blackjack while playing and after the hand, with many cards', () => {
    expect(
      isPng(renderBlackjack({ playerName: 'A', player: [2, 3], dealer: [4, 5], hideHole: true, playerTotal: '5', dealerTotal: '4 + ?' })),
    ).toBe(true);
    expect(
      isPng(
        renderBlackjack({
          playerName: 'A very long display name that must be truncated somewhere',
          player: [1, 14, 27, 40, 2, 15, 28, 41],
          dealer: [13, 26, 39],
          hideHole: false,
          playerTotal: '21',
          dealerTotal: '30 BUST',
          banner: { text: 'DEALER BUSTS', tone: 'win' },
        }),
      ),
    ).toBe(true);
  });

  it('renders every slot symbol and outcome', () => {
    for (const sym of SLOT_SYMBOLS) {
      expect(isPng(renderSlots({ reels: [sym, sym, sym], symbols: SLOT_SYMBOLS, outcome: 'triple' }))).toBe(true);
    }
    expect(isPng(renderSlots({ reels: ['🍒', '🍋', '🔔'], symbols: SLOT_SYMBOLS, outcome: 'none' }))).toBe(true);
  });

  it('has every roulette number on the wheel exactly once', () => {
    expect([...WHEEL_ORDER].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i));
    expect(isPng(renderRoulette({ n: 0, color: 'green', bet: '#0', win: true, traits: 'Green · Zero' }))).toBe(true);
  });

  it('renders high card and coin flip', () => {
    expect(isPng(renderHighCard({ nameA: 'A', nameB: 'B', a: 1, b: 2, winner: 'a' }))).toBe(true);
    expect(isPng(renderCoin({ side: 'tails', call: 'heads', win: false }))).toBe(true);
    expect(isPng(renderCoin({ side: 'heads', call: 'heads', win: true }))).toBe(true);
  });
});
