/**
 * The pose relay (requirements 23.31): what leaves an athlete's phone so that the hall can see the costume move. NUMBERS ONLY: twelve
 * joint points (the shoulders, elbows, wrists, hips, knees and ankles, right then left) and one head tilt, each a whole number. Never a
 * picture, never more than this. Pure: the server validates and clamps with `parsePose`, the page makes and reads the same shape.
 */
import { ASPECT, cleanJoints, type Joints, type P, type Two } from "./figure.ts";

export const POINTS = 12;
export const MAX_TILT = 40;
/** At most 2 a second per place; a post that comes sooner is dropped, not refused (23.31). */
export const POSE_GAP_MS = 500;

export interface WirePose {
  /** 24 whole numbers 0..100: x then y of each of the twelve points, across the picture's width and down its height. */
  pts: number[];
  /** Head tilt in degrees, a whole number -40..40. */
  tilt: number;
}

const ORDER = ["sh", "el", "wr", "hip", "kn", "an"] as const;
const int = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(n)));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Joints to the wire shape: quantised to 1 part in 100. */
export function toWire(joints: Joints, aspect: number = ASPECT): WirePose {
  const j = cleanJoints(joints, aspect);
  const pts: number[] = [];
  for (const name of ORDER) for (const p of j[name]) pts.push(int((p.x / aspect) * 100, 0, 100), int(p.y * 100, 0, 100));
  return { pts, tilt: int(j.tilt, -MAX_TILT, MAX_TILT) };
}

/** The wire shape back to joints, for drawing. Always safe to draw. */
export function fromWire(w: WirePose, aspect: number = ASPECT): Joints {
  const at = (i: number): P => ({ x: (num(w.pts[i * 2]) / 100) * aspect, y: num(w.pts[i * 2 + 1]) / 100 });
  const pair = (k: number): Two<P> => [at(k * 2), at(k * 2 + 1)];
  return cleanJoints({ sh: pair(0), el: pair(1), wr: pair(2), hip: pair(3), kn: pair(4), an: pair(5), tilt: num(w.tilt) }, aspect);
}

/**
 * Whatever came in, a valid wire pose or `null`: exactly the keys `pts` and `tilt`, exactly 24 finite numbers, each rounded and clamped
 * to 0..100, the tilt clamped to -40..40. Anything else is dropped.
 */
export function parsePose(raw: unknown): WirePose | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 2 || !keys.includes("pts") || !keys.includes("tilt")) return null;
  if (!Array.isArray(o.pts) || o.pts.length !== POINTS * 2) return null;
  if (typeof o.tilt !== "number" || !Number.isFinite(o.tilt)) return null;
  const pts: number[] = [];
  for (const v of o.pts as unknown[]) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    pts.push(int(v, 0, 100));
  }
  return { pts, tilt: int(o.tilt, -MAX_TILT, MAX_TILT) };
}

/** True when a post may be taken: `last` is the time of the place's last taken pose, or `null`. */
export const poseRateOk = (last: number | null, now: number): boolean => last === null || now - last >= POSE_GAP_MS;
