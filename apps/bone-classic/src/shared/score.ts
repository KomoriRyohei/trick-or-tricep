/**
 * The score arithmetic: bite 45 + form 15 + fit 10 + volume 30 = 100. Pure.
 * The judge gives the first three; the volume comes from the device's loudness number, mapped here with a clamp.
 */
export const MAX = { bite: 45, form: 15, fit: 10, volume: 30 } as const;

export interface Parts {
  bite: number;
  form: number;
  fit: number;
  volume: number;
}

/**
 * Volume points from the device's loudness number (0 to 100). Anything that is not a finite number is 0.
 * Rounded down, so 30 is reached only at 100.
 */
export function volumePoints(loud: unknown): number {
  if (typeof loud !== "number" || !Number.isFinite(loud)) return 0;
  const clamped = Math.min(100, Math.max(0, loud));
  return Math.min(MAX.volume, Math.floor((clamped * MAX.volume) / 100));
}

/** A whole number from 0 to `max`, or `null` if `value` is not a finite number. Used on whatever the model returns. */
export function clampInt(value: unknown, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(0, Math.round(value)));
}

export const totalOf = (p: Parts): number => p.bite + p.form + p.fit + p.volume;
