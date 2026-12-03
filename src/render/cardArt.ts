/**
 * Card art drawn in code. Suits are vector shapes so they render the same on every OS, even without
 * emoji fonts. The only image files are the Flush.io brand assets in assets/brand (logo and fox mascot).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GlobalFonts, Image, type SKRSContext2D } from '@napi-rs/canvas';
import { card, isRed, type Suit } from '../cards/deck.js';

let fontsLoaded = false;
/** Registers any .ttf/.otf in assets/fonts (optional) so text looks the same everywhere. */
export function loadFonts(dir = join(process.cwd(), 'assets', 'fonts')): void {
  if (fontsLoaded) return;
  fontsLoaded = true;
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    if (/\.(ttf|otf)$/i.test(f)) GlobalFonts.registerFromPath(join(dir, f));
  }
}

const brandCache = new Map<string, Image | null>();
/**
 * Loads an image from assets/brand once (cached). Returns null if the file is missing,
 * so the images fall back to the plain vector design instead of crashing.
 */
export function brandImage(file: 'flush-f-white.png' | 'fox-mascot.png'): Image | null {
  if (!brandCache.has(file)) {
    const path = join(process.cwd(), 'assets', 'brand', file);
    let img: Image | null;
    try {
      img = new Image();
      img.src = readFileSync(path);
    } catch {
      img = null;
    }
    brandCache.set(file, img && img.width > 0 ? img : null);
  }
  return brandCache.get(file) ?? null;
}

/** Draws the white Flush "F" centred on (cx, cy), `height` tall. Returns false if the logo is missing. */
export function drawBrandLogo(ctx: SKRSContext2D, cx: number, cy: number, height: number): boolean {
  const logo = brandImage('flush-f-white.png');
  if (!logo) return false;
  const w = (logo.width / logo.height) * height;
  ctx.drawImage(logo, cx - w / 2, cy - height / 2, w, height);
  return true;
}

export const FONT = '"Inter", "Segoe UI", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif';

export const COLORS = {
  feltCenter: '#17604a',
  feltMid: '#0d3b2e',
  feltEdge: '#061a13',
  gold: '#f2c14e',
  goldDeep: '#c8922a',
  text: '#ffffff',
  textMuted: '#b9d8cb',
  red: '#d7263d',
  black: '#17181c',
  cardFace: '#fffdf8',
  cardFace2: '#f1ece1',
  /** Flush.io brand red (from the logo) and a darker shade for gradients. */
  brand: '#ec001f',
  brandDeep: '#8a0012',
};

export function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Draws a suit symbol centred on (cx, cy) fitting in a box of `size`. */
export function drawSuit(ctx: SKRSContext2D, suit: Suit, cx: number, cy: number, size: number, color: string): void {
  const s = size;
  ctx.save();
  ctx.fillStyle = color;
  const circle = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const poly = (pts: Array<[number, number]>) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  };
  switch (suit) {
    case 'hearts':
      circle(cx - 0.235 * s, cy - 0.14 * s, 0.25 * s);
      circle(cx + 0.235 * s, cy - 0.14 * s, 0.25 * s);
      poly([
        [cx - 0.475 * s, cy - 0.07 * s],
        [cx + 0.475 * s, cy - 0.07 * s],
        [cx, cy + 0.46 * s],
      ]);
      break;
    case 'diamonds':
      poly([
        [cx, cy - 0.5 * s],
        [cx + 0.36 * s, cy],
        [cx, cy + 0.5 * s],
        [cx - 0.36 * s, cy],
      ]);
      break;
    case 'spades':
      circle(cx - 0.235 * s, cy + 0.06 * s, 0.24 * s);
      circle(cx + 0.235 * s, cy + 0.06 * s, 0.24 * s);
      poly([
        [cx - 0.465 * s, cy - 0.0 * s],
        [cx + 0.465 * s, cy - 0.0 * s],
        [cx, cy - 0.5 * s],
      ]);
      poly([
        [cx, cy + 0.05 * s],
        [cx - 0.17 * s, cy + 0.5 * s],
        [cx + 0.17 * s, cy + 0.5 * s],
      ]);
      break;
    case 'clubs':
      circle(cx, cy - 0.24 * s, 0.215 * s);
      circle(cx - 0.235 * s, cy + 0.08 * s, 0.215 * s);
      circle(cx + 0.235 * s, cy + 0.08 * s, 0.215 * s);
      circle(cx, cy + 0.02 * s, 0.12 * s);
      poly([
        [cx, cy - 0.02 * s],
        [cx - 0.17 * s, cy + 0.5 * s],
        [cx + 0.17 * s, cy + 0.5 * s],
      ]);
      break;
  }
  ctx.restore();
}

export interface DrawCardOptions {
  owned: boolean;
  count?: number;
  highlight?: boolean;
}

/** Draws one card at (x, y) with size w × h. Missing cards are drawn as faded "ghosts". */
export function drawCard(ctx: SKRSContext2D, cardId: number, x: number, y: number, w: number, h: number, opts: DrawCardOptions): void {
  const c = card(cardId);
  const radius = w * 0.1;
  const ink = opts.owned ? (isRed(c.suit) ? COLORS.red : COLORS.black) : 'rgba(255,255,255,0.20)';

  ctx.save();
  if (opts.owned) {
    ctx.shadowColor = opts.highlight ? 'rgba(242,193,78,0.85)' : 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = opts.highlight ? w * 0.22 : w * 0.12;
    ctx.shadowOffsetY = opts.highlight ? 0 : w * 0.05;
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, COLORS.cardFace);
    grad.addColorStop(1, COLORS.cardFace2);
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = opts.highlight ? Math.max(2, w * 0.035) : 1;
    ctx.strokeStyle = opts.highlight ? COLORS.gold : 'rgba(0,0,0,0.18)';
    roundRect(ctx, x, y, w, h, radius);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    roundRect(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.setLineDash([w * 0.06, w * 0.05]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Corner index (top-left and rotated bottom-right).
  const corner = () => {
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${Math.round(h * (c.rank === '10' ? 0.15 : 0.17))}px ${FONT}`;
    ctx.fillText(c.rank, x + w * 0.16, y + h * 0.05);
    drawSuit(ctx, c.suit, x + w * 0.16, y + h * 0.29, w * 0.17, ink);
  };
  corner();
  if (w >= 60) {
    // Mini cards skip the rotated corner so it does not crowd the centre.
    ctx.save();
    ctx.translate(x + w, y + h);
    ctx.rotate(Math.PI);
    ctx.translate(-x, -y);
    corner();
    ctx.restore();
  }

  // Centre: big suit for number cards and aces, a framed letter for J/Q/K.
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (c.rank === 'J' || c.rank === 'Q' || c.rank === 'K') {
    ctx.strokeStyle = opts.owned ? 'rgba(200,146,42,0.75)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, w * 0.02);
    roundRect(ctx, x + w * 0.27, y + h * 0.2, w * 0.46, h * 0.6, w * 0.06);
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(h * 0.3)}px ${FONT}`;
    ctx.fillText(c.rank, cx, cy - h * 0.05);
    drawSuit(ctx, c.suit, cx, cy + h * 0.19, w * 0.17, ink);
  } else {
    drawSuit(ctx, c.suit, cx, cy, w * (c.rank === 'A' ? 0.58 : 0.42), ink);
  }

  // Duplicate badge.
  if (opts.owned && (opts.count ?? 1) > 1) {
    const r = w * 0.17;
    const bx = x + w - r * 0.7;
    const by = y + r * 0.7;
    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.goldDeep;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = COLORS.black;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(r * 0.95)}px ${FONT}`;
    ctx.fillText(`×${opts.count}`, bx, by + 1);
  }
  ctx.restore();
}

/** Face-down card: Flush.io red back with a white lattice and the Flush "F" in the middle. */
export function drawCardBack(ctx: SKRSContext2D, x: number, y: number, w: number, h: number): void {
  const radius = w * 0.1;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = w * 0.12;
  ctx.shadowOffsetY = w * 0.05;
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, COLORS.brand);
  grad.addColorStop(1, COLORS.brandDeep);
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.stroke();

  const inset = w * 0.08;
  const ix = x + inset;
  const iy = y + inset;
  const iw = w - inset * 2;
  const ih = h - inset * 2;
  ctx.save();
  roundRect(ctx, ix, iy, iw, ih, radius * 0.6);
  ctx.clip();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, w * 0.012);
  const step = w * 0.13;
  for (let i = -ih; i < iw + ih; i += step) {
    ctx.beginPath();
    ctx.moveTo(ix + i, iy);
    ctx.lineTo(ix + i + ih, iy + ih);
    ctx.moveTo(ix + i, iy + ih);
    ctx.lineTo(ix + i + ih, iy);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, w * 0.02);
  roundRect(ctx, ix, iy, iw, ih, radius * 0.6);
  ctx.stroke();

  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.fillStyle = COLORS.brand;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.27, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (!drawBrandLogo(ctx, cx, cy, w * 0.3)) drawSuit(ctx, 'spades', cx, cy, w * 0.22, '#ffffff');
  ctx.restore();
}

/** Casino felt background with vignette and a thin gold frame. */
export function drawFelt(ctx: SKRSContext2D, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75);
  g.addColorStop(0, COLORS.feltCenter);
  g.addColorStop(0.55, COLORS.feltMid);
  g.addColorStop(1, COLORS.feltEdge);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal texture.
  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  for (let i = -h; i < w; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + h, h);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(242,193,78,0.45)';
  ctx.lineWidth = 2;
  roundRect(ctx, 12, 12, w - 24, h - 24, 22);
  ctx.stroke();
}

/** Truncates text with an ellipsis to fit maxWidth using the current font. */
export function fitText(ctx: SKRSContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}
