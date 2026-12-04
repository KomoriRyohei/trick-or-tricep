/**
 * The skeleton as an X-ray: bone-light strokes on the dark plate. `buildSkeleton` is pure and returns shapes tagged with the
 * part of the body they belong to; `renderSkeleton` turns them into SVG text, grouped so that the plate can move the groups
 * (torso, arms, legs, head, jaw, belt) with transforms. Only numbers go into the SVG text, never visitor text.
 * It is the content of the game, a bodybuilder, not a mascot. It poses; as the belt's score rises ("pride", 0 to 1) it puffs
 * its ribcage and lifts its chin. Ten rib pairs (bars 0 to 9, bottom up) and the collarbone (bar 10) are the keys of the
 * rib xylophone (shared/xylophone.ts).
 */
import { chestLift, chinDeg, puffOf, type Gaze, type Mood } from "../shared/haunt.ts";
import { COLLAR_BAR, RIB_PAIRS } from "../shared/xylophone.ts";

export const VIEW_W = 240;
export const VIEW_H = 320;
const CX = VIEW_W / 2;

export type Part = "spine" | "ribs" | "collar" | "arms" | "legs" | "pelvis" | "skull" | "jaw" | "belt";
export type Fill = "bone" | "plate" | "dark" | "tint";
export type Seg = readonly ["M", number, number] | readonly ["L", number, number] | readonly ["Q", number, number, number, number] | readonly ["Z"];

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  part: Part;
}
export interface Circle {
  cx: number;
  cy: number;
  r: number;
  fill: Fill;
  part: Part;
}
export interface Ellipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Degrees. */
  rot: number;
  fill: Fill;
  part: Part;
}
export interface PathShape {
  segs: Seg[];
  w: number;
  fill: "none" | Fill;
  part: Part;
  /** The xylophone bar this stroke is the key of. */
  bar?: number;
}
export interface SkeletonModel {
  lines: Line[];
  circles: Circle[];
  ellipses: Ellipse[];
  paths: PathShape[];
  /** The skull's centre (the head turns around its x). */
  head: { x: number; y: number };
  /** The way the jaw drops (a unit vector), and its hinge for a side view. */
  jaw: { ax: number; ay: number; hx: number; hy: number; side: boolean };
  /** Where the belt's engraving goes. */
  plaque: { x: number; y: number };
  headView: View;
}

export type View = "front" | "back" | "side";
interface Stance {
  view: View;
  /** Direction of the upper arm and the forearm in degrees from straight down, right then left. 90 is level, 180 is up. */
  upper: [number, number];
  fore: [number, number];
  /** The thighs' angle from straight down, right then left. */
  legs: [number, number];
  /** Shoulder width factor. */
  wide?: number;
  /** Shoulders raised, in drawing units (a shrug). */
  raise?: number;
}

export const STANCES: Record<string, Stance> = {
  "front-double-biceps": { view: "front", upper: [88, 88], fore: [165, 165], legs: [10, 10] },
  "front-lat-spread": { view: "front", upper: [48, 48], fore: [30, 30], legs: [9, 9], wide: 1.12 },
  "side-chest": { view: "side", upper: [20, 35], fore: [150, 130], legs: [8, 14] },
  "back-double-biceps": { view: "back", upper: [88, 88], fore: [165, 165], legs: [10, 10] },
  "back-lat-spread": { view: "back", upper: [50, 50], fore: [32, 32], legs: [9, 9], wide: 1.12 },
  "side-triceps": { view: "side", upper: [8, 15], fore: [12, 20], legs: [6, 16] },
  "abs-and-thighs": { view: "front", upper: [125, 125], fore: [205, 205], legs: [14, 26] },
  "most-muscular": { view: "front", upper: [60, 60], fore: [235, 235], legs: [11, 11], wide: 1.08 },
};

/** What the skeleton does after something happened (the moods of shared/haunt.ts). */
const MOOD_STANCES: Record<Exclude<Mood, "pose">, Stance> = {
  proud: STANCES["most-muscular"]!,
  shrug: { view: "front", upper: [52, 52], fore: [108, 108], legs: [9, 9], raise: 6 },
  point: { view: "front", upper: [172, 14], fore: [176, 8], legs: [9, 9] },
  back: { view: "back", upper: [14, 16], fore: [10, 12], legs: [8, 8] },
};

const rad = (deg: number): number => (deg * Math.PI) / 180;
const r1 = (n: number): number => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const finite = (n: number, fallback: number): number => (Number.isFinite(n) ? n : fallback);

/** Small gestures laid over the pose (requirements 18.28 to 18.30): point at the button, cup a hand to the ear, count on the fingers. */
export type Gesture = "point" | "listen" | "count";

export interface BuildOptions {
  mood?: Mood;
  gaze?: Gaze;
  gesture?: Gesture;
  /** The sockets shift down toward the button (0 to 1). */
  look?: number;
  /** Finger bones held up on the right hand (0 to 4). Default: all four, spread. */
  fingers?: number;
}

/** Arms for the gestures. The right arm (screen right) does the work. */
const GESTURE_STANCES: Record<Gesture, Stance> = {
  point: { view: "front", upper: [34, 12], fore: [28, 8], legs: [9, 9] },
  listen: { view: "front", upper: [150, 14], fore: [250, 8], legs: [9, 9] },
  count: { view: "front", upper: [172, 14], fore: [176, 8], legs: [9, 9] },
};

/** `pride` is clamped to 0..1. An unknown pose is drawn as the first. */
export function buildSkeleton(poseId: string, pride: number, opts: BuildOptions = {}): SkeletonModel {
  const mood = opts.mood ?? "pose";
  // a mood wins over a gesture; a gesture wins over the pose
  const st = mood !== "pose" ? MOOD_STANCES[mood] : opts.gesture ? GESTURE_STANCES[opts.gesture] : (STANCES[poseId] ?? STANCES["front-double-biceps"]!);
  const lookDy = 2.4 * clamp(finite(opts.look ?? 0, 0), 0, 1);
  const fingers = opts.fingers === undefined ? undefined : clamp(Math.floor(finite(opts.fingers, 0)), 0, 4);
  const p = clamp(finite(pride, 0), 0, 1);
  const view = st.view;
  const headView: View = mood === "back" ? "back" : opts.gaze === "viewer" ? "front" : opts.gaze === "away" ? "back" : view;
  const side = view === "side";

  const lines: Line[] = [];
  const circles: Circle[] = [];
  const ellipses: Ellipse[] = [];
  const paths: PathShape[] = [];

  // Every coordinate goes through these two, so nothing can leave the view box.
  const kx = (n: number): number => r1(clamp(finite(n, CX), 1, VIEW_W - 1));
  const ky = (n: number): number => r1(clamp(finite(n, 1), 1, VIEW_H - 1));
  const line = (x1: number, y1: number, x2: number, y2: number, w: number, part: Part): void => {
    lines.push({ x1: kx(x1), y1: ky(y1), x2: kx(x2), y2: ky(y2), w, part });
  };
  const ring = (cx: number, cy: number, r: number, part: Part, fill: Fill = "plate"): void => {
    circles.push({ cx: kx(cx), cy: ky(cy), r: r1(r), fill, part });
  };
  const oval = (cx: number, cy: number, rx: number, ry: number, rot: number, part: Part, fill: Fill): void => {
    ellipses.push({ cx: kx(cx), cy: ky(cy), rx: r1(rx), ry: r1(ry), rot: r1(rot), fill, part });
  };
  const M = (x: number, y: number): Seg => ["M", kx(x), ky(y)];
  const L = (x: number, y: number): Seg => ["L", kx(x), ky(y)];
  const Q = (cx: number, cy: number, x: number, y: number): Seg => ["Q", kx(cx), ky(cy), kx(x), ky(y)];
  const Z: Seg = ["Z"];
  const path = (part: Part, w: number, fill: PathShape["fill"], segs: Seg[], bar?: number): void => {
    paths.push(bar === undefined ? { part, w, fill, segs } : { part, w, fill, segs, bar });
  };
  /** The two lumps at the end of a long bone. */
  const knob = (x: number, y: number, r: number, nx: number, ny: number, part: Part): void => {
    ring(x - nx * r * 0.5, y - ny * r * 0.5, r * 0.74, part);
    ring(x + nx * r * 0.5, y + ny * r * 0.5, r * 0.74, part);
  };
  const longBone = (ax: number, ay: number, bx: number, by: number, w: number, ra: number, rb: number, part: Part): void => {
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    line(ax, ay, bx, by, w, part);
    knob(ax, ay, ra, nx, ny, part);
    knob(bx, by, rb, nx, ny, part);
  };

  const w = (side ? 0.4 : 1) * (st.wide ?? 1);
  const puff = puffOf(p);
  const lift = chestLift(p);
  const neck = { x: CX, y: 80 - lift };
  const pelvis = { x: CX, y: 172 };
  const sx = 38 * w;
  const sy = 94 - lift - (st.raise ?? 0);

  // ---- spine: a cord and a vertebra every 8 units, growing toward the pelvis
  line(neck.x, neck.y, pelvis.x, pelvis.y, 1.4, "spine");
  let k = 0;
  for (let y = neck.y + 4; y < pelvis.y - 2; y += 8, k++) oval(CX, y, (side ? 3 : 3.6) + k * 0.18 + (view === "back" ? 0.8 : 0), 2.5, 0, "spine", "bone");

  // ---- ribs: ten pairs of curved ribs, bar 0 at the bottom. They bow out, widest in the middle, and puff with pride
  for (let i = 0; i < RIB_PAIRS; i++) {
    const y0 = neck.y + 10 + i * 7.1;
    const hw = Math.max(5, (12 + 20 * Math.sin((Math.PI * (i + 1.4)) / 11.6)) * puff * w);
    const endX = view === "back" ? 0.45 * hw : i <= 6 ? 4 : 0.55 * hw;
    for (const s of [1, -1]) {
      path("ribs", 2.2, "none", [M(CX + s * 3, y0), Q(CX + s * hw * 1.12, y0 - 3, CX + s * hw, y0 + 8), Q(CX + s * hw * 0.92, y0 + 16, CX + s * endX, y0 + 15)], RIB_PAIRS - 1 - i);
    }
  }
  if (view === "front") {
    path("ribs", 2.4, "none", [M(CX, neck.y + 8), L(CX, neck.y + 50)]);
    oval(CX, neck.y + 12, 5, 3, 0, "ribs", "tint");
    line(CX, neck.y + 50, CX, neck.y + 57, 1.4, "ribs");
  }

  // ---- collarbones (front, side) or shoulder blades (back): bar 10
  const sides: [number, number][] = [[1, 0], [-1, 1]];
  for (const [s] of sides) {
    if (view === "back") {
      path("collar", 2.6, "none", [M(CX + s * 6, sy + 6), L(CX + s * sx * 0.95, sy - 1)], COLLAR_BAR);
      path("collar", 1.6, "tint", [M(CX + s * 7, sy + 8), Q(CX + s * sx * 0.95, sy + 10, CX + s * sx * 0.8, sy + 34), Q(CX + s * sx * 0.4, sy + 36, CX + s * 7, sy + 8), Z]);
    } else {
      path("collar", 3.2, "none", [M(CX + s * 3, neck.y + 4), Q(CX + s * sx * 0.55, neck.y - 1, CX + s * sx, sy)], COLLAR_BAR);
    }
  }

  // ---- arms: humerus, radius and ulna, a wrist, a palm and finger bones
  for (const [s, i] of sides) {
    const shoulder = { x: CX + s * sx, y: sy };
    const ua = rad(st.upper[i]!);
    const fa = rad(st.fore[i]!);
    const elbow = { x: shoulder.x + s * Math.sin(ua) * 44, y: shoulder.y + Math.cos(ua) * 44 };
    const wrist = { x: elbow.x + s * Math.sin(fa) * 38, y: elbow.y + Math.cos(fa) * 38 };
    longBone(shoulder.x, shoulder.y, elbow.x, elbow.y, 3.6, 5.2, 4.4, "arms");
    const len = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) || 1;
    const dx = (wrist.x - elbow.x) / len;
    const dy = (wrist.y - elbow.y) / len;
    const nx = -dy;
    const ny = dx;
    line(elbow.x + nx * 1.5, elbow.y + ny * 1.5, wrist.x + nx * 1.2, wrist.y + ny * 1.2, 2.2, "arms");
    line(elbow.x - nx * 1.5, elbow.y - ny * 1.5, wrist.x - nx * 1.2, wrist.y - ny * 1.2, 2.2, "arms");
    knob(wrist.x, wrist.y, 3.2, nx, ny, "arms");
    const palm = { x: wrist.x + dx * 4, y: wrist.y + dy * 4 };
    ring(palm.x, palm.y, 3, "arms");
    const digits = [[-0.17, 6, 5], [0.16, 5.6, 4.6], [-0.5, 5, 4], [0.95, 4, 3]] as const;
    digits.forEach(([spread, a, b], n) => {
      // on the right hand the gestures choose how many finger bones are up; the others are curled to the palm
      const up = s === 1 && fingers !== undefined ? n < fingers : true;
      const stretch = s === 1 && fingers === 1 ? 1.6 : 1;
      const ang = fa + spread;
      if (!up) {
        line(palm.x, palm.y, palm.x + s * Math.sin(ang) * 2.2, palm.y + Math.cos(ang) * 2.2, 1.4, "arms");
        return;
      }
      const f1 = { x: palm.x + s * Math.sin(ang) * a * stretch, y: palm.y + Math.cos(ang) * a * stretch };
      const f2 = { x: f1.x + s * Math.sin(ang + 0.2) * b * stretch, y: f1.y + Math.cos(ang + 0.2) * b * stretch };
      line(palm.x, palm.y, f1.x, f1.y, 1.4, "arms");
      line(f1.x, f1.y, f2.x, f2.y, 1.3, "arms");
    });
    ring(shoulder.x, shoulder.y, 3.2, "arms", "bone");
  }

  // ---- pelvis: two wings, a sacrum, a pubic arch
  const wing = side ? 9 : 22;
  for (const s of [1, -1]) {
    path("pelvis", 2.4, "tint", [M(CX + s * 3, pelvis.y - 6), Q(CX + s * wing * 1.5, pelvis.y - 12, CX + s * wing * 1.25, pelvis.y + 8), Q(CX + s * wing * 0.85, pelvis.y + 22, CX + s * 3, pelvis.y + 17)]);
  }
  oval(CX, pelvis.y + 5, side ? 3 : 4.6, 8, 0, "pelvis", "tint");
  if (!side) path("pelvis", 1.8, "none", [M(CX - 8, pelvis.y + 18), Q(CX, pelvis.y + 26, CX + 8, pelvis.y + 18)]);

  // ---- legs: femur, tibia and fibula, ankle, foot bones
  const hipY = pelvis.y + 14;
  const hipX = side ? 6 : 15;
  for (const [s, i] of sides) {
    const hip = { x: CX + s * hipX, y: hipY };
    const ta = rad(st.legs[i]!);
    const knee = { x: hip.x + s * Math.sin(ta) * 58, y: hip.y + Math.cos(ta) * 58 };
    const sa = rad(st.legs[i]! * 0.4);
    const ankle = { x: knee.x + s * Math.sin(sa) * 56, y: knee.y + Math.cos(sa) * 56 };
    longBone(hip.x, hip.y, knee.x, knee.y, 4.6, 5.4, 5.2, "legs");
    const len = Math.hypot(ankle.x - knee.x, ankle.y - knee.y) || 1;
    const nx = -(ankle.y - knee.y) / len;
    const ny = (ankle.x - knee.x) / len;
    line(knee.x + nx * 1.8, knee.y + ny * 1.8, ankle.x + nx * 1.4, ankle.y + ny * 1.4, 3, "legs");
    line(knee.x - nx * 2.2, knee.y - ny * 2.2, ankle.x - nx * 1.8, ankle.y - ny * 1.8, 1.8, "legs");
    knob(ankle.x, ankle.y, 3.4, nx, ny, "legs");
    const dir = side ? 1 : s;
    for (const [n, reach] of [[0, 14], [1, 13], [2, 11]] as const) line(ankle.x + dir * 3, ankle.y + 3 + n * 1.6, ankle.x + dir * reach, ankle.y + 4 + n * 1.6, 1.6, "legs");
  }

  // ---- the belt: a band of vertebrae round the pelvis, with a plaque for the engraving
  const by = pelvis.y + 4;
  const half = side ? 14 : 30;
  const count = side ? 5 : 9;
  for (let j = 0; j < count; j++) {
    const x = CX - half + (j * 2 * half) / (count - 1);
    oval(x, by + 3 * (1 - ((x - CX) / half) ** 2), 4.4, 5, 0, "belt", "plate");
  }
  const pw = side ? 12 : 23;
  path("belt", 1.6, "bone", [M(CX - pw + 3, by - 4), L(CX + pw - 3, by - 4), Q(CX + pw, by - 4, CX + pw, by + 1), Q(CX + pw, by + 8, CX + pw - 3, by + 8), L(CX - pw + 3, by + 8), Q(CX - pw, by + 8, CX - pw, by + 1), Q(CX - pw, by - 4, CX - pw + 3, by - 4), Z]);

  // ---- skull, tilted up with pride around the base of the neck
  const tilt = side ? chinDeg(p) : chinDeg(p) * 0.35;
  const headUp = 3 * p;
  const at = (dx: number, dy: number): { x: number; y: number } => {
    const a = rad(tilt);
    return { x: neck.x + dx * Math.cos(a) - dy * Math.sin(a), y: neck.y - headUp + dx * Math.sin(a) + dy * Math.cos(a) };
  };
  const pt = (dx: number, dy: number): Seg => M(at(dx, dy).x, at(dx, dy).y);
  const pl = (dx: number, dy: number): Seg => L(at(dx, dy).x, at(dx, dy).y);
  const pq = (cdx: number, cdy: number, dx: number, dy: number): Seg => Q(at(cdx, cdy).x, at(cdx, cdy).y, at(dx, dy).x, at(dx, dy).y);
  const tooth = (dx: number, y1: number, y2: number, part: Part): void => line(at(dx, y1).x, at(dx, y1).y, at(dx, y2).x, at(dx, y2).y, 1.4, part);
  // the sockets are dark holes; when the skeleton looks down at the button they sit a little lower
  const hole = (dx: number, dy: number, r: number): void => ring(at(dx, dy + lookDy).x, at(dx, dy + lookDy).y, r, "skull", "dark");

  const nk = at(0, -8);
  line(neck.x, neck.y, nk.x, nk.y, 3, "spine");
  const c = at(0, -40);
  let hinge = at(0, -21);
  if (headView === "front") {
    oval(c.x, c.y, 17, 18.5, tilt, "skull", "tint");
    hole(-7, -40, 4.8);
    hole(7, -40, 4.8);
    path("skull", 1.2, "dark", [pt(0, -33), pl(-2.8, -26.5), pl(2.8, -26.5), Z]);
    for (const s of [1, -1]) path("skull", 1.6, "none", [pt(s * 15, -34), pq(s * 17, -27, s * 11, -24)]);
    path("skull", 1.2, "none", [pt(-9.5, -26), pl(-9.5, -19.5), pl(9.5, -19.5), pl(9.5, -26)]);
    for (const dx of [-6, -3, 0, 3, 6]) tooth(dx, -23, -19.5, "skull");
    path("jaw", 2.4, "plate", [pt(-11, -19.5), pq(-13, -11, -6, -7.5), pl(6, -7.5), pq(13, -11, 11, -19.5)]);
    for (const dx of [-5, -2.5, 0, 2.5, 5]) tooth(dx, -19.5, -16.5, "jaw");
  } else if (headView === "side") {
    oval(c.x, c.y, 16.5, 18.5, tilt, "skull", "tint");
    hole(6.5, -41, 4.6);
    hole(-3, -34, 1.8);
    path("skull", 1.2, "dark", [pt(14.5, -37), pl(20, -30), pl(14.5, -29.5), Z]);
    path("skull", 1.4, "none", [pt(6, -34.5), pl(-3, -30)]);
    path("skull", 1.2, "none", [pt(8, -31), pl(16.5, -27.5), pl(16.5, -22), pl(8, -22)]);
    for (const dx of [9, 11.5, 14]) tooth(dx, -24.5, -22, "skull");
    hinge = at(-2, -27);
    path("jaw", 2.4, "plate", [pt(-2, -27), pl(-4, -14), pq(2, -7.5, 13, -8.5), pl(16, -17), pl(16.5, -21.5)]);
    for (const dx of [9.5, 12, 14.5]) tooth(dx, -21, -18, "jaw");
  } else {
    oval(c.x, c.y, 17, 18.5, tilt, "skull", "tint");
    path("skull", 1.2, "none", [pt(0, -58), pl(0, -24)]);
    path("skull", 1.2, "none", [pt(-14, -33), pq(0, -27, 14, -33)]);
    path("skull", 1.2, "none", [pt(-9, -52), pq(-14, -42, -12, -34)]);
    path("skull", 1.2, "none", [pt(9, -52), pq(14, -42, 12, -34)]);
    path("jaw", 2, "none", [pt(-12, -26), pl(-9, -14)]);
    path("jaw", 2, "none", [pt(12, -26), pl(9, -14)]);
  }

  const a = rad(tilt);
  return {
    lines,
    circles,
    ellipses,
    paths,
    head: { x: r1(c.x), y: r1(c.y) },
    jaw: { ax: r1(-Math.sin(a) * 100) / 100, ay: r1(Math.cos(a) * 100) / 100, hx: r1(hinge.x), hy: r1(hinge.y), side: headView === "side" },
    plaque: { x: CX, y: r1(by + 5.6) },
    headView,
  };
}

const FILLS: Record<Fill, string> = { bone: "var(--bone)", plate: "var(--plate)", dark: "var(--void)", tint: "var(--bone-tint)" };
const GROUPS: Record<Part, "torso" | "arms" | "legs" | "head" | "jaw" | "belt"> = {
  spine: "torso",
  ribs: "torso",
  collar: "torso",
  arms: "arms",
  legs: "legs",
  pelvis: "legs",
  skull: "head",
  jaw: "jaw",
  belt: "belt",
};

const dOf = (segs: readonly Seg[]): string => segs.map((s) => (s[0] === "Z" ? "Z" : s[0] === "Q" ? `Q${s[1]} ${s[2]} ${s[3]} ${s[4]}` : `${s[0]}${s[1]} ${s[2]}`)).join("");

/** SVG text for the model. Only numbers go in. Colours are the page's CSS variables. The groups carry `data-g`. */
export function renderSkeleton(model: SkeletonModel, label: string): string {
  const safe = label.replace(/[&<>"]/g, "");
  const out: Record<string, string[]> = { legs: [], torso: [], arms: [], belt: [], head: [], jaw: [] };
  const glows: string[] = [];
  for (const e of model.ellipses) out[GROUPS[e.part]]!.push(`<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="rotate(${e.rot} ${e.cx} ${e.cy})" stroke-width="1.6" fill="${FILLS[e.fill]}"/>`);
  for (const s of model.paths) {
    const d = dOf(s.segs);
    out[GROUPS[s.part]]!.push(`<path d="${d}" stroke-width="${s.w}" fill="${s.fill === "none" ? "none" : FILLS[s.fill]}"${s.bar !== undefined ? ` data-bar="${s.bar}"` : ""}/>`);
    if (s.bar !== undefined) glows.push(`<path class="glow" data-bar="${s.bar}" d="${d}" stroke-width="${s.w + 3.4}"/>`);
  }
  for (const l of model.lines) out[GROUPS[l.part]]!.push(`<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke-width="${l.w}"/>`);
  for (const c of model.circles) out[GROUPS[c.part]]!.push(`<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" stroke-width="1.5" fill="${FILLS[c.fill]}"/>`);
  out.torso!.push(...glows);
  const g = (name: string, body: string[], extra = ""): string => `<g data-g="${name}"${extra}>${body.join("")}</g>`;
  const head = g("head", [...out.head!, g("jaw", out.jaw!)]);
  const plaque = `<text data-engrave x="${model.plaque.x}" y="${model.plaque.y}" text-anchor="middle" font-size="5.6" font-weight="700" stroke="none" fill="var(--void)"></text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${safe}" fill="none" stroke="var(--bone)" stroke-linecap="round" stroke-linejoin="round">`,
    `<g data-g="fig">`,
    g("legs", out.legs!),
    g("torso", out.torso!),
    g("arms", out.arms!),
    g("belt", [...out.belt!, plaque]),
    head,
    `</g></svg>`,
  ].join("");
}
