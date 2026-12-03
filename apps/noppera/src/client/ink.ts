/**
 * The weight of the ink: the strokes of the face being made grow from a thin grey line at score 0 to a thick black one at 100,
 * with a visible step at the limit. Pure. `width` is in the units of the mask's drawing (viewBox 200 wide), `tone` is a grey level 0 to 255.
 */
export const INK_MIN = 1;
export const INK_SPAN = 4.5;
export const INK_STEP = 1.5;
const TONE_LIGHT = 170;
const TONE_DARK = 24;

export interface Ink {
  width: number;
  tone: number;
}

export function inkFor(score: number, limit: number): Ink {
  const s = Number.isNaN(score) ? 0 : Math.min(100, Math.max(0, score));
  const over = s >= limit;
  const t = s / 100;
  return {
    width: INK_MIN + INK_SPAN * t + (over ? INK_STEP : 0),
    tone: Math.round(TONE_LIGHT - (TONE_LIGHT - TONE_DARK) * t),
  };
}

/** A grey level as a CSS color. */
export const toneColor = (tone: number): string => `rgb(${tone} ${tone} ${Math.max(0, tone - 4)})`;
