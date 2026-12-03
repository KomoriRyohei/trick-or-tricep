/**
 * Loudness as one number, from frames measured on the device. Pure: frames are RMS values from 0 to 1 that the page
 * reads from a Web Audio analyser. Only the number leaves the device; the frames are never sent or kept.
 */
const FLOOR_DB = -80;
/** The shout that is this many dB above the room is the loudest the scale knows (100). */
const SPAN_DB = 40;

const clean = (frames: readonly number[]): number[] => frames.map((f) => (Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0));

export const rmsToDb = (rms: number): number => Math.max(FLOOR_DB, 20 * Math.log10(Math.max(rms, 1e-4)));

/** The room's level: the mean of the ambient frames in dB. With no frames, silence. */
export function baselineDb(ambient: readonly number[]): number {
  const dbs = clean(ambient).map(rmsToDb);
  return dbs.length === 0 ? FLOOR_DB : dbs.reduce((a, b) => a + b, 0) / dbs.length;
}

/**
 * 0 to 100: the peak and the mean of the louder half of the shout, in dB above the room, averaged and scaled
 * so that 40 dB above the room is 100. A shout no louder than the room is 0.
 */
export function loudFrom(ambient: readonly number[], shout: readonly number[]): number {
  const dbs = clean(shout).map(rmsToDb);
  if (dbs.length === 0) return 0;
  const base = baselineDb(ambient);
  const sorted = [...dbs].sort((a, b) => b - a);
  const top = sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 2)));
  const peakAbove = Math.max(0, sorted[0]! - base);
  const topAbove = Math.max(0, top.reduce((a, b) => a + b, 0) / top.length - base);
  return Math.min(100, Math.max(0, Math.round(((peakAbove + topAbove) / 2 / SPAN_DB) * 100)));
}
