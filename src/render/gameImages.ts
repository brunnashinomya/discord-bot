/**
 * Images for the casino mini-games. Everything is drawn as vectors (no emoji fonts needed),
 * so the pictures look the same on Windows and inside the Docker image. Flush.io branding
 * (card backs, roulette centre, coin faces) comes from assets/brand.
 */
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import {
  COLORS,
  FONT,
  brandImage,
  drawBrandLogo,
  drawCard,
  drawCardBack,
  drawFelt,
  drawSuit,
  fitText,
  loadFonts,
  roundRect,
} from './cardArt.js';

export type Tone = 'win' | 'lose' | 'push' | 'gold' | 'info';

const TONES: Record<Tone, { from: string; to: string; text: string }> = {
  win: { from: '#2fb46a', to: '#156b3c', text: '#ffffff' },
  lose: { from: '#c8283a', to: '#6e0f1a', text: '#ffffff' },
  push: { from: '#6a6f78', to: '#33363c', text: '#ffffff' },
  gold: { from: '#ffd978', to: '#c8922a', text: '#2a1a00' },
  info: { from: '#1d4f40', to: '#0b2a21', text: COLORS.gold },
};

// ---------------------------------------------------------------- shared pieces

/** A rounded label like "SOFT 17" or "WINNER". */
function drawPill(ctx: SKRSContext2D, text: string, cx: number, cy: number, size: number, tone: Tone): void {
  ctx.save();
  ctx.font = `800 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + size * 1.3;
  const h = size * 1.75;
  const t = TONES[tone];
  const g = ctx.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  g.addColorStop(0, t.from);
  g.addColorStop(1, t.to);
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = g;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(242,193,78,0.7)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = t.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 1);
  ctx.restore();
}

/** A wide ribbon across the table with the result ("YOU WIN", "BUST"…). */
function drawBanner(ctx: SKRSContext2D, text: string, cx: number, cy: number, width: number, tone: Tone): void {
  const h = 74;
  const t = TONES[tone];
  ctx.save();
  // Ribbon tails.
  ctx.fillStyle = t.to;
  for (const dir of [-1, 1]) {
    const ex = cx + (dir * width) / 2;
    ctx.beginPath();
    ctx.moveTo(ex - dir * 30, cy - h / 2 + 12);
    ctx.lineTo(ex + dir * 34, cy - h / 2 + 12);
    ctx.lineTo(ex + dir * 16, cy + 6);
    ctx.lineTo(ex + dir * 34, cy + h / 2 + 12);
    ctx.lineTo(ex - dir * 30, cy + h / 2 + 12);
    ctx.closePath();
    ctx.fill();
  }
  const g = ctx.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  g.addColorStop(0, t.from);
  g.addColorStop(1, t.to);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = g;
  roundRect(ctx, cx - width / 2, cy - h / 2, width, h, 10);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = t.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 40px ${FONT}`;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 4;
  ctx.fillText(text, cx, cy + 2);
  ctx.restore();
}

/** Text printed on the felt along a smile-shaped curve (circle centre above the text). */
function drawArcText(ctx: SKRSContext2D, text: string, cx: number, cy: number, radius: number): void {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0);
  let angle = Math.PI / 2 + total / (2 * radius);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [...text].forEach((ch, i) => {
    const w = widths[i] ?? 0;
    const a = angle - w / (2 * radius);
    ctx.save();
    ctx.translate(cx + radius * Math.cos(a), cy + radius * Math.sin(a));
    ctx.rotate(a - Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    angle -= w / radius;
  });
  ctx.restore();
}

function label(ctx: SKRSContext2D, text: string, x: number, y: number, size: number, color = COLORS.text, align: 'left' | 'center' | 'right' = 'center') {
  ctx.save();
  ctx.font = `800 ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 4;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** "NAME [pill]" centred as one group on cx. */
function labelWithPill(
  ctx: SKRSContext2D,
  text: string,
  size: number,
  color: string,
  pill: string,
  tone: Tone,
  cx: number,
  cy: number,
): void {
  const pillSize = Math.round(size * 0.8);
  ctx.save();
  ctx.font = `800 ${size}px ${FONT}`;
  const tw = ctx.measureText(text).width;
  ctx.font = `800 ${pillSize}px ${FONT}`;
  const pw = ctx.measureText(pill).width + pillSize * 1.3;
  ctx.restore();
  const gap = 14;
  const x0 = cx - (tw + gap + pw) / 2;
  label(ctx, text, x0, cy, size, color, 'left');
  drawPill(ctx, pill, x0 + tw + gap + pw / 2, cy, pillSize, tone);
}

/** Lays out a hand of cards centred on cx, overlapping when the row would be too wide. */
function drawHand(
  ctx: SKRSContext2D,
  cards: Array<number | 'back'>,
  cx: number,
  y: number,
  cw: number,
  maxWidth: number,
): void {
  const ch = cw * 1.4;
  const n = cards.length;
  const step = n > 1 ? Math.min(cw + 14, (maxWidth - cw) / (n - 1)) : 0;
  const rowW = cw + step * (n - 1);
  const x0 = cx - rowW / 2;
  cards.forEach((c, i) => {
    const x = x0 + step * i;
    if (c === 'back') drawCardBack(ctx, x, y, cw, ch);
    else drawCard(ctx, c, x, y, cw, ch, { owned: true });
  });
}

// ---------------------------------------------------------------- Blackjack

export interface BlackjackImageInput {
  playerName: string;
  player: number[];
  dealer: number[];
  /** Dealer's second card face down (hand still in play). */
  hideHole: boolean;
  playerTotal: string;
  dealerTotal: string;
  banner?: { text: string; tone: Tone };
}

export function renderBlackjack(input: BlackjackImageInput): Buffer {
  loadFonts();
  const W = 900;
  const H = 600;
  const CW = 118;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawFelt(ctx, W, H);

  // Table printing.
  ctx.save();
  ctx.strokeStyle = 'rgba(242,193,78,0.35)';
  ctx.lineWidth = 2;
  for (const r of [520, 590]) {
    ctx.beginPath();
    ctx.arc(W / 2, -260, r, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(242,193,78,0.6)';
  ctx.font = `700 17px ${FONT}`;
  drawArcText(ctx, 'BLACKJACK PAYS 2 POINTS  ·  DEALER STANDS ON 17', W / 2, -260, 555);
  ctx.restore();

  // Dealer.
  const dealerCards: Array<number | 'back'> = input.hideHole ? [input.dealer[0] ?? 1, 'back'] : input.dealer;
  labelWithPill(ctx, 'DEALER', 20, COLORS.textMuted, input.dealerTotal, 'info', W / 2, 36);
  drawHand(ctx, dealerCards, W / 2, 60, CW, 720);

  // Player.
  const py = H - 60 - CW * 1.4;
  drawHand(ctx, input.player, W / 2, py, CW, 720);
  ctx.save();
  ctx.font = `800 22px ${FONT}`;
  const name = fitText(ctx, input.playerName, 420);
  ctx.restore();
  labelWithPill(ctx, name, 22, COLORS.text, input.playerTotal, 'gold', W / 2, H - 32);

  if (input.banner) drawBanner(ctx, input.banner.text, W / 2, 300, 440, input.banner.tone);
  return canvas.toBuffer('image/png');
}

// ---------------------------------------------------------------- High card

export interface HighCardImageInput {
  nameA: string;
  nameB: string;
  a: number;
  b: number;
  winner: 'a' | 'b';
}

export function renderHighCard(input: HighCardImageInput): Buffer {
  loadFonts();
  const W = 820;
  const H = 440;
  const CW = 170;
  const CH = CW * 1.4;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawFelt(ctx, W, H);

  const sides = [
    { name: input.nameA, id: input.a, cx: W / 2 - 200, win: input.winner === 'a' },
    { name: input.nameB, id: input.b, cx: W / 2 + 200, win: input.winner === 'b' },
  ];
  const top = 78;
  for (const s of sides) {
    ctx.save();
    ctx.font = `800 24px ${FONT}`;
    const name = fitText(ctx, s.name, 300);
    ctx.restore();
    label(ctx, name, s.cx, 46, 24, s.win ? COLORS.gold : COLORS.textMuted);
    ctx.save();
    if (!s.win) ctx.globalAlpha = 0.72;
    drawCard(ctx, s.id, s.cx - CW / 2, top, CW, CH, { owned: true, highlight: s.win });
    ctx.restore();
    if (s.win) drawPill(ctx, 'WINNER', s.cx, top + CH + 36, 18, 'gold');
  }

  // VS medallion.
  const cx = W / 2;
  const cy = top + CH / 2;
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy - 10, 4, cx, cy, 48);
  g.addColorStop(0, '#ffe7a3');
  g.addColorStop(1, COLORS.goldDeep);
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  label(ctx, 'VS', cx, cy + 2, 32, '#3a2400');
  return canvas.toBuffer('image/png');
}

// ---------------------------------------------------------------- Slots

type SymbolDrawer = (ctx: SKRSContext2D, cx: number, cy: number, s: number) => void;

function radial(ctx: SKRSContext2D, cx: number, cy: number, r: number, light: string, dark: string) {
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  return g;
}

const SLOT_DRAW: Record<string, SymbolDrawer> = {
  '🍒': (ctx, cx, cy, s) => {
    ctx.save();
    ctx.strokeStyle = '#2f7d32';
    ctx.lineWidth = s * 0.05;
    ctx.lineCap = 'round';
    const joint: [number, number] = [cx + s * 0.08, cy - s * 0.42];
    for (const [bx, by] of [
      [cx - s * 0.2, cy + s * 0.0],
      [cx + s * 0.2, cy + s * 0.08],
    ] as Array<[number, number]>) {
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + s * 0.02, cy - s * 0.25, joint[0], joint[1]);
      ctx.stroke();
    }
    ctx.fillStyle = '#43a047';
    ctx.beginPath();
    ctx.ellipse(joint[0] + s * 0.14, joint[1] + s * 0.02, s * 0.15, s * 0.06, -0.4, 0, Math.PI * 2);
    ctx.fill();
    for (const [bx, by] of [
      [cx - s * 0.2, cy + s * 0.18],
      [cx + s * 0.2, cy + s * 0.26],
    ] as Array<[number, number]>) {
      ctx.fillStyle = radial(ctx, bx, by, s * 0.21, '#ff6b78', '#9e0016');
      ctx.beginPath();
      ctx.arc(bx, by, s * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.arc(bx - s * 0.07, by - s * 0.07, s * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },
  '🍋': (ctx, cx, cy, s) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.35);
    ctx.fillStyle = radial(ctx, 0, 0, s * 0.42, '#fff59d', '#e0a800');
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.4, s * 0.29, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const dx of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(dx * s * 0.42, 0, s * 0.07, s * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(160,110,0,0.5)';
    ctx.lineWidth = s * 0.02;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.4, s * 0.29, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  },
  '🔔': (ctx, cx, cy, s) => {
    ctx.save();
    const gold = ctx.createLinearGradient(cx - s * 0.4, 0, cx + s * 0.4, 0);
    gold.addColorStop(0, '#b87d10');
    gold.addColorStop(0.4, '#ffe27a');
    gold.addColorStop(1, '#a86e08');
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.44, s * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy + s * 0.38, s * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.4, cy + s * 0.28);
    ctx.bezierCurveTo(cx - s * 0.26, cy + s * 0.15, cx - s * 0.34, cy - s * 0.4, cx, cy - s * 0.4);
    ctx.bezierCurveTo(cx + s * 0.34, cy - s * 0.4, cx + s * 0.26, cy + s * 0.15, cx + s * 0.4, cy + s * 0.28);
    ctx.closePath();
    ctx.fill();
    roundRect(ctx, cx - s * 0.45, cy + s * 0.22, s * 0.9, s * 0.11, s * 0.05);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,70,0,0.6)';
    ctx.lineWidth = s * 0.02;
    ctx.stroke();
    ctx.restore();
  },
  '⭐': (ctx, cx, cy, s) => {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? s * 0.48 : s * 0.2;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + r * Math.cos(a);
      const py = cy + s * 0.03 + r * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = radial(ctx, cx, cy, s * 0.5, '#fff3b0', '#f0a800');
    ctx.fill();
    ctx.strokeStyle = '#b06f00';
    ctx.lineWidth = s * 0.025;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  },
  '💎': (ctx, cx, cy, s) => {
    ctx.save();
    const top = cy - s * 0.3;
    const girdle = cy - s * 0.08;
    const tip = cy + s * 0.44;
    const pts: Array<[number, number]> = [
      [cx - s * 0.22, top],
      [cx + s * 0.22, top],
      [cx + s * 0.45, girdle],
      [cx, tip],
      [cx - s * 0.45, girdle],
    ];
    const g = ctx.createLinearGradient(cx - s * 0.45, top, cx + s * 0.45, tip);
    g.addColorStop(0, '#d9fbff');
    g.addColorStop(0.5, '#5fd3f3');
    g.addColorStop(1, '#1688b5');
    ctx.fillStyle = g;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,90,130,0.8)';
    ctx.lineWidth = s * 0.02;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.45, girdle);
    ctx.lineTo(cx + s * 0.45, girdle);
    for (const fx of [-0.22, 0.22]) {
      ctx.moveTo(cx + fx * s, top);
      ctx.lineTo(cx + fx * s * 0.45, girdle);
      ctx.lineTo(cx, tip);
    }
    ctx.moveTo(cx, top);
    ctx.lineTo(cx - s * 0.1, girdle);
    ctx.moveTo(cx, top);
    ctx.lineTo(cx + s * 0.1, girdle);
    ctx.stroke();
    ctx.restore();
  },
  '♠️': (ctx, cx, cy, s) => {
    drawSuit(ctx, 'spades', cx, cy, s * 0.96, COLORS.goldDeep);
    drawSuit(ctx, 'spades', cx, cy + s * 0.01, s * 0.84, COLORS.black);
  },
  /** Jackpot: the Flush.io fox in a gold medallion (a spade if assets/brand/fox-mascot.png is missing). */
  '🦊': (ctx, cx, cy, s) => {
    const fox = brandImage('fox-mascot.png');
    if (!fox) {
      SLOT_DRAW['♠️']?.(ctx, cx, cy, s);
      return;
    }
    const r = s * 0.47;
    ctx.save();
    ctx.fillStyle = radial(ctx, cx, cy, r + s * 0.05, '#ffe27a', COLORS.goldDeep);
    ctx.beginPath();
    ctx.arc(cx, cy, r + s * 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(fox, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  },
};

export interface SlotsImageInput {
  /** The emoji symbols from games/logic (SLOT_SYMBOLS). */
  reels: string[];
  /** Every symbol, in order, so the reels can show the neighbours above and below. */
  symbols: readonly string[];
  outcome: 'jackpot' | 'triple' | 'pair' | 'none';
}

export function renderSlots(input: SlotsImageInput): Buffer {
  loadFonts();
  const W = 780;
  const H = 440;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawFelt(ctx, W, H);

  // Cabinet.
  const bx = 50;
  const by = 30;
  const bw = W - 100;
  const bh = H - 60;
  ctx.save();
  const body = ctx.createLinearGradient(0, by, 0, by + bh);
  body.addColorStop(0, COLORS.brand);
  body.addColorStop(1, COLORS.brandDeep);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = body;
  roundRect(ctx, bx, by, bw, bh, 28);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // Marquee with bulbs.
  label(ctx, 'SLOTS', W / 2, by + 44, 30, COLORS.gold);
  for (const dx of [-100, 100]) {
    if (!drawBrandLogo(ctx, W / 2 + dx, by + 44, 34)) drawSuit(ctx, 'spades', W / 2 + dx, by + 44, 26, COLORS.gold);
  }
  for (let i = 0; i < 15; i++) {
    const x = bx + 40 + (i * (bw - 80)) / 14;
    ctx.fillStyle = i % 2 === 0 ? '#fff4c2' : '#f2c14e';
    ctx.beginPath();
    ctx.arc(x, by + 84, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Reels.
  const rw = 170;
  const rh = 190;
  const gap = 22;
  const rx0 = (W - (3 * rw + 2 * gap)) / 2;
  const ry = by + 104;
  const counts = new Map<string, number>();
  for (const r of input.reels) counts.set(r, (counts.get(r) ?? 0) + 1);
  input.reels.forEach((sym, i) => {
    const x = rx0 + i * (rw + gap);
    const matched = input.outcome !== 'none' && (counts.get(sym) ?? 0) >= 2;
    ctx.save();
    roundRect(ctx, x, ry, rw, rh, 14);
    ctx.clip();
    const face = ctx.createLinearGradient(0, ry, 0, ry + rh);
    face.addColorStop(0, '#9c9c9c');
    face.addColorStop(0.5, '#ffffff');
    face.addColorStop(1, '#9c9c9c');
    ctx.fillStyle = face;
    ctx.fillRect(x, ry, rw, rh);
    const idx = Math.max(0, input.symbols.indexOf(sym));
    const n = input.symbols.length;
    const above = input.symbols[(idx + n - 1 - i) % n] ?? sym;
    const below = input.symbols[(idx + 2 + i) % n] ?? sym;
    ctx.globalAlpha = 0.45;
    SLOT_DRAW[above]?.(ctx, x + rw / 2, ry + rh / 2 - 132, 104);
    SLOT_DRAW[below]?.(ctx, x + rw / 2, ry + rh / 2 + 132, 104);
    ctx.globalAlpha = 1;
    SLOT_DRAW[sym]?.(ctx, x + rw / 2, ry + rh / 2, 112);
    const shade = ctx.createLinearGradient(0, ry, 0, ry + rh);
    shade.addColorStop(0, 'rgba(0,0,0,0.45)');
    shade.addColorStop(0.25, 'rgba(0,0,0,0)');
    shade.addColorStop(0.75, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = shade;
    ctx.fillRect(x, ry, rw, rh);
    ctx.restore();
    ctx.save();
    if (matched) {
      ctx.shadowColor = 'rgba(242,193,78,0.95)';
      ctx.shadowBlur = 18;
    }
    ctx.strokeStyle = matched ? COLORS.gold : '#2a0710';
    ctx.lineWidth = matched ? 5 : 4;
    roundRect(ctx, x, ry, rw, rh, 14);
    ctx.stroke();
    ctx.restore();
  });

  // Pay line.
  const ly = ry + rh / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(215,38,61,0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rx0 - 10, ly);
  ctx.lineTo(rx0 + 3 * rw + 2 * gap + 10, ly);
  ctx.stroke();
  ctx.fillStyle = COLORS.gold;
  for (const [x, dir] of [
    [rx0 - 12, 1],
    [rx0 + 3 * rw + 2 * gap + 12, -1],
  ] as Array<[number, number]>) {
    ctx.beginPath();
    ctx.moveTo(x, ly - 11);
    ctx.lineTo(x + dir * 14, ly);
    ctx.lineTo(x, ly + 11);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const result = {
    jackpot: { text: 'JACKPOT!', tone: 'gold' as Tone },
    triple: { text: 'THREE OF A KIND', tone: 'win' as Tone },
    pair: { text: 'PAIR', tone: 'win' as Tone },
    none: { text: 'NO MATCH', tone: 'push' as Tone },
  }[input.outcome];
  drawPill(ctx, result.text, W / 2, by + bh - 34, 20, result.tone);
  return canvas.toBuffer('image/png');
}

// ---------------------------------------------------------------- Roulette

/** European wheel order, clockwise from 0. */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12,
  35, 3, 26,
] as const;

const POCKET = { red: '#c8102e', black: '#1b1c20', green: '#0b8a3e' } as const;

export interface RouletteImageInput {
  n: number;
  color: 'green' | 'red' | 'black';
  bet: string;
  win: boolean;
  /** e.g. "Red · Odd · High" */
  traits: string;
}

export function renderRoulette(input: RouletteImageInput): Buffer {
  loadFonts();
  const W = 820;
  const H = 420;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawFelt(ctx, W, H);

  const cx = 225;
  const cy = 218;
  const step = (Math.PI * 2) / WHEEL_ORDER.length;
  const k = WHEEL_ORDER.indexOf(input.n as (typeof WHEEL_ORDER)[number]);
  const colorOf = (n: number) => (n === 0 ? POCKET.green : [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n) ? POCKET.red : POCKET.black);

  // Wooden rim.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = radial(ctx, cx, cy, 190, '#8a5427', '#2e1a0b');
  ctx.beginPath();
  ctx.arc(cx, cy, 190, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 176, 0, Math.PI * 2);
  ctx.stroke();

  // Pockets: the winning one sits at the top, under the pointer.
  WHEEL_ORDER.forEach((num, i) => {
    const mid = -Math.PI / 2 + (i - k) * step;
    ctx.fillStyle = colorOf(num);
    ctx.beginPath();
    ctx.arc(cx, cy, 174, mid - step / 2, mid + step / 2);
    ctx.arc(cx, cy, 100, mid + step / 2, mid - step / 2, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.translate(cx + 156 * Math.cos(mid), cy + 156 * Math.sin(mid));
    ctx.rotate(mid + Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${i === k ? 16 : 13}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 0, 0);
    ctx.restore();
  });
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 138, 0, Math.PI * 2);
  ctx.stroke();

  // Cone with the Flush.io logo in the centre (gold turret if the logo file is missing).
  ctx.fillStyle = radial(ctx, cx, cy, 100, '#9a6232', '#3b220f');
  ctx.beginPath();
  ctx.arc(cx, cy, 100, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (brandImage('flush-f-white.png')) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = radial(ctx, cx, cy, 66, '#ff3b52', COLORS.brandDeep);
    ctx.beginPath();
    ctx.arc(cx, cy, 64, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 64, 0, Math.PI * 2);
    ctx.stroke();
    drawBrandLogo(ctx, cx, cy, 70);
  } else {
    ctx.save();
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (let a = 0; a < 4; a++) {
      const ang = Math.PI / 4 + (a * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 62 * Math.cos(ang), cy + 62 * Math.sin(ang));
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = radial(ctx, cx, cy, 24, '#fff0b8', COLORS.goldDeep);
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ball in the winning pocket + pointer.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = radial(ctx, cx, cy - 120, 10, '#ffffff', '#b8b8b8');
  ctx.beginPath();
  ctx.arc(cx, cy - 120, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.moveTo(cx - 14, cy - 206);
  ctx.lineTo(cx + 14, cy - 206);
  ctx.lineTo(cx, cy - 180);
  ctx.closePath();
  ctx.fill();

  // Result chip.
  const rx = 600;
  const ry = 150;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = POCKET[input.color];
  ctx.beginPath();
  ctx.arc(rx, ry, 82, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.setLineDash([18, 14]);
  ctx.beginPath();
  ctx.arc(rx, ry, 72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(rx, ry, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  label(ctx, String(input.n), rx, ry + 3, 64);
  label(ctx, input.traits, rx, ry + 116, 20, COLORS.textMuted);
  label(ctx, `Your bet: ${input.bet}`, rx, ry + 152, 22);
  drawPill(ctx, input.win ? 'YOU WIN' : 'NO LUCK', rx, ry + 206, 20, input.win ? 'win' : 'lose');
  return canvas.toBuffer('image/png');
}

// ---------------------------------------------------------------- Coin flip

export function renderCoin(input: { side: 'heads' | 'tails'; call: string; win: boolean }): Buffer {
  loadFonts();
  const W = 560;
  const H = 380;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawFelt(ctx, W, H);
  const cx = W / 2;
  const cy = 162;
  const R = 122;

  // Shadow on the felt, edge, ridges, face.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx + 8, cy + R + 4, R * 0.9, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = radial(ctx, cx, cy, R, '#ffe9a6', '#9c6a12');
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(110,70,0,0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + (R - 9) * Math.cos(a), cy + (R - 9) * Math.sin(a));
    ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
    ctx.stroke();
  }
  ctx.fillStyle = radial(ctx, cx, cy, R - 14, '#fff1bf', '#d4a02f');
  ctx.beginPath();
  ctx.arc(cx, cy, R - 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,90,10,0.7)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 24, 0, Math.PI * 2);
  ctx.stroke();

  // Faces: heads = the Flush.io fox mascot, tails = the Flush.io logo on brand red.
  // Falls back to the original crown / spade designs if the files in assets/brand are missing.
  const faceR = R - 15;
  const fox = brandImage('fox-mascot.png');
  const logo = brandImage('flush-f-white.png');
  const ink = '#8a5a0c';
  if (input.side === 'heads' && fox) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(fox, cx - faceR, cy - faceR, faceR * 2, faceR * 2);
    ctx.restore();
  } else if (input.side === 'tails' && logo) {
    ctx.fillStyle = radial(ctx, cx, cy, faceR, '#ff3b52', COLORS.brandDeep);
    ctx.beginPath();
    ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
    ctx.fill();
    drawBrandLogo(ctx, cx, cy - 4, faceR * 1.05);
  } else if (input.side === 'heads') {
    // Crown.
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy + 8);
    ctx.lineTo(cx - 54, cy - 40);
    ctx.lineTo(cx - 24, cy - 14);
    ctx.lineTo(cx, cy - 52);
    ctx.lineTo(cx + 24, cy - 14);
    ctx.lineTo(cx + 54, cy - 40);
    ctx.lineTo(cx + 48, cy + 8);
    ctx.closePath();
    ctx.fill();
    roundRect(ctx, cx - 50, cy + 12, 100, 14, 4);
    ctx.fill();
    for (const [x, y] of [
      [cx - 54, cy - 44],
      [cx, cy - 56],
      [cx + 54, cy - 44],
    ] as Array<[number, number]>) {
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    drawSuit(ctx, 'spades', cx, cy - 14, 86, ink);
  }
  ctx.strokeStyle = 'rgba(140,90,10,0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
  ctx.stroke();
  drawPill(ctx, input.side.toUpperCase(), cx, cy + R - 4, 17, 'gold');

  label(ctx, `You called ${input.call.toUpperCase()}`, cx - 70, H - 38, 20);
  drawPill(ctx, input.win ? 'YOU WIN' : 'NO LUCK', cx + 120, H - 38, 18, input.win ? 'win' : 'lose');
  return canvas.toBuffer('image/png');
}
