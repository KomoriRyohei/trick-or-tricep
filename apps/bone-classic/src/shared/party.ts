/**
 * The party look's decisions (requirements 24): contrast of two colours, what counts as a good cheer, the pieces of a confetti burst.
 * Pure: numbers and strings in, numbers and strings out. No DOM, no clock, no Math.random.
 */

const finite = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/** The share of one channel (0 to 255) in the relative luminance (WCAG 2). */
const channel = (v: number): number => {
  const s = Math.min(255, Math.max(0, v)) / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** The relative luminance of a `#rrggbb` colour (0 for anything else). */
export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return 0;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => channel(parseInt(h, 16)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** The contrast ratio of two colours, from 1 (equal) to 21 (black on white). Symmetric. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** A cheer's total (0 to 100) from which the hall throws confetti. */
export const GOOD_CHEER = 60;
export const isGoodCheer = (total: unknown): boolean => finite(total) >= GOOD_CHEER;

export type SweetKind = "wrapped" | "corn" | "pop" | "star";
export const SWEETS: readonly SweetKind[] = ["wrapped", "corn", "pop", "star"];
export const SWEET_COLOURS = ["accent1", "accent2", "accent3", "white"] as const;
export const MAX_PIECES = 40;

export interface Piece {
  kind: SweetKind;
  /** The name of a palette token (`--accent1` ...). */
  colour: (typeof SWEET_COLOURS)[number];
  /** Where it starts, in percent of the layer's width. */
  x: number;
  /** How far it drifts sideways, in percent of the layer's width (-30 to 30). */
  dx: number;
  /** Turn in degrees, and size in px. */
  rot: number;
  size: number;
  /** Delay in ms (0 to 400). */
  delay: number;
}

/** A small deterministic generator (mulberry32): the same seed gives the same numbers. */
function rng(seed: number): () => number {
  let a = (Math.floor(finite(seed)) | 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The pieces of one burst: `n` (0 to 40) of them, always the same for the same seed. */
export function confettiPieces(seed: number, n: number): Piece[] {
  const count = Math.min(MAX_PIECES, Math.max(0, Math.floor(finite(n))));
  const next = rng(seed);
  return Array.from({ length: count }, () => ({
    kind: SWEETS[Math.floor(next() * SWEETS.length)]!,
    colour: SWEET_COLOURS[Math.floor(next() * SWEET_COLOURS.length)]!,
    x: Math.round(next() * 100),
    dx: Math.round((next() - 0.5) * 60),
    rot: Math.round(next() * 360),
    size: 14 + Math.round(next() * 10),
    delay: Math.round(next() * 400),
  }));
}

/** One sweet as a small inline drawing (outlined, flat fills). `colour` is a token name from `SWEET_COLOURS`. */
export function sweetSvg(kind: SweetKind, colour: Piece["colour"]): string {
  const fill = `var(--${colour === "white" ? "white" : colour})`;
  const o = `stroke="var(--outline)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
  switch (kind) {
    case "wrapped":
      return `<svg viewBox="0 0 32 20" aria-hidden="true"><path d="M2 3 L9 8 L9 12 L2 17 Z M30 3 L23 8 L23 12 L30 17 Z" fill="var(--accent3)" ${o}/><rect x="8" y="3" width="16" height="14" rx="6" fill="${fill}" ${o}/></svg>`;
    case "corn":
      return `<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M12 2 L22 25 L2 25 Z" fill="var(--white)" ${o}/><path d="M7.4 14 L16.6 14 L22 25 L2 25 Z" fill="${fill}" ${o}/></svg>`;
    case "pop":
      return `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 17 V30" ${o} fill="none"/><circle cx="12" cy="10" r="8" fill="${fill}" ${o}/><path d="M8 10 q4 -5 8 0" fill="none" ${o}/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 L15 9 L22 9.5 L16.5 14 L18.5 22 L12 17.5 L5.5 22 L7.5 14 L2 9.5 L9 9 Z" fill="${fill}" ${o}/></svg>`;
  }
}
