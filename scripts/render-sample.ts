/**
 * Writes sample images to ./tmp so the art can be checked without Discord:
 *   npm run render:sample
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { bestHands } from '../src/poker/evaluator.js';
import { renderCollection } from '../src/render/collectionImage.js';
import { renderSingleCard } from '../src/render/singleCard.js';
import { renderBlackjack, renderCoin, renderHighCard, renderRoulette, renderSlots } from '../src/render/gameImages.js';
import { SLOT_SYMBOLS } from '../src/games/logic.js';

mkdirSync('tmp', { recursive: true });

const owned = new Map<number, number>();
// A typical mid-season collection (17 cards, a few duplicates).
for (const id of [1, 5, 8, 11, 13, 14, 16, 18, 22, 25, 26, 31, 34, 39, 40, 49, 20]) owned.set(id, 1);
owned.set(13, 2);
owned.set(25, 3);

const top = bestHands(owned.keys(), 3);
writeFileSync(
  'tmp/collection-sample.png',
  await renderCollection({ displayName: 'HighRoller_99', seasonNumber: 1, owned, topHands: top }),
);
writeFileSync(
  'tmp/collection-empty.png',
  await renderCollection({ displayName: 'NewPlayer', seasonNumber: 1, owned: new Map(), topHands: [] }),
);
const full = new Map(Array.from({ length: 52 }, (_, i) => [i + 1, 1] as [number, number]));
writeFileSync(
  'tmp/collection-full.png',
  await renderCollection({ displayName: 'The 52/52 Master', seasonNumber: 3, owned: full, topHands: bestHands(full.keys(), 3) }),
);
writeFileSync('tmp/drop-sample.png', renderSingleCard(25));
writeFileSync('tmp/drop-ace.png', renderSingleCard(1));

// Casino games.
writeFileSync(
  'tmp/game-blackjack-playing.png',
  renderBlackjack({ playerName: 'HighRoller_99', player: [23, 6], dealer: [52, 33], hideHole: true, playerTotal: '16', dealerTotal: '10 + ?' }),
);
writeFileSync(
  'tmp/game-blackjack-done.png',
  renderBlackjack({
    playerName: 'HighRoller_99',
    player: [23, 6, 41, 2],
    dealer: [52, 33, 11],
    hideHole: false,
    playerTotal: '20',
    dealerTotal: '27 BUST',
    banner: { text: 'DEALER BUSTS', tone: 'win' },
  }),
);
writeFileSync(
  'tmp/game-blackjack-natural.png',
  renderBlackjack({
    playerName: 'HighRoller_99',
    player: [1, 26],
    dealer: [35, 44],
    hideHole: false,
    playerTotal: '21',
    dealerTotal: '13',
    banner: { text: 'BLACKJACK!', tone: 'gold' },
  }),
);
writeFileSync('tmp/game-highcard.png', renderHighCard({ nameA: 'HighRoller_99', nameB: 'Dealer', a: 25, b: 9, winner: 'a' }));
writeFileSync('tmp/game-slots-pair.png', renderSlots({ reels: ['🍒', '💎', '🍒'], symbols: SLOT_SYMBOLS, outcome: 'pair' }));
writeFileSync('tmp/game-slots-jackpot.png', renderSlots({ reels: ['🦊', '🦊', '🦊'], symbols: SLOT_SYMBOLS, outcome: 'jackpot' }));
writeFileSync('tmp/game-slots-none.png', renderSlots({ reels: ['🍋', '🔔', '⭐'], symbols: SLOT_SYMBOLS, outcome: 'none' }));
writeFileSync('tmp/game-roulette.png', renderRoulette({ n: 23, color: 'red', bet: 'Red', win: true, traits: 'Red · Odd · High' }));
writeFileSync('tmp/game-coin-heads.png', renderCoin({ side: 'heads', call: 'heads', win: true }));
writeFileSync('tmp/game-coin-tails.png', renderCoin({ side: 'tails', call: 'heads', win: false }));

console.log('Top hands:', top.map((h) => h.label).join(' | '));
console.log('Wrote collection, drop and game-* samples to tmp/');
