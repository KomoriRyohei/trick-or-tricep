/**
 * The skeleton as an X-ray: bone-light strokes on the dark plate. `buildSkeleton` is pure and returns shapes tagged with the
 * part of the body they belong to; `renderSkeleton` turns them into SVG text, grouped so that the plate can move the groups
 * (torso, arms, legs, head, jaw, belt) with transforms. Only numbers and our own fixed words (the quirks' region labels) go into
 * the SVG text, never visitor text. The contestant's number card shows digits only.
 * It is the content of the game, a bodybuilder, not a mascot. It poses; as the belt's score rises ("pride", 0 to 1) it puffs
 * its ribcage and lifts its chin. Ten rib pairs (bars 0 to 9, bottom up) and the collarbone (bar 10) are the keys of the
 * rib xylophone (shared/xylophone.ts). A contestant (requirements 19) adds quirks, a prop, a number card and, in three poses,
 * an act; seen side-on the body is nearly one thin line while the skull, the card and the quirks keep their size.
 */
import { unwindOf } from "../shared/entrance.ts";
import { chestLift, chinDeg, puffOf, type Gaze, type Mood } from "../shared/haunt.ts";
import { isKind, type Kind } from "../shared/kinds.ts";
import { POSES } from "../shared/poses.ts";
import { isMonsterQuirkId, isQuirkId } from "../shared/quirks.ts";
import { COLLAR_BAR, RIB_PAIRS } from "../shared/xylophone.ts";
import { bodySvg, HEAD_R, type BodyInfo } from "./costumebody.ts";
import { drawCanopic, drawKind, drawMonsterQuirk, monsterLimbs } from "./monsterdraw.ts";
import { drawAct, drawCard, drawProp, drawQuirk, type Limb, type P, type QCtx } from "./quirkdraw.ts";

export const VIEW_W = 240;
export const VIEW_H = 320;
const CX = VIEW_W / 2;
/** Side-on, the body's x distance from the centre line is multiplied by this (requirements 19.16). */
export const SIDE_SQUASH = 0.12;

export type Part = "spine" | "ribs" | "collar" | "arms" | "legs" | "pelvis" | "skull" | "jaw" | "belt";
export type Fill = "bone" | "plate" | "dark" | "tint" | "hot" | "gold" | "none";
/** A stroke colour other than the default bone: bright wood and bone, a warm gold for metal, dark gaps, a faint tint. */
export type Tone = "hot" | "gold" | "void" | "tint";
export type Seg = readonly ["M", number, number] | readonly ["L", number, number] | readonly ["Q", number, number, number, number] | readonly ["Z"];

/** What a shape may carry besides its place: the quirk it belongs to (`q`), a motion for the plate (`fx`, with numbers `prm`). */
export interface Tag {
  q?: string;
  fx?: string;
  prm?: readonly number[];
}
export type Extra = Tag & { tone?: Tone };

export interface Line extends Tag {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  part: Part;
  tone?: Tone;
}
export interface Circle extends Tag {
  cx: number;
  cy: number;
  r: number;
  fill: Fill;
  part: Part;
  tone?: Tone;
}
export interface Ellipse extends Tag {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Degrees. */
  rot: number;
  fill: Fill;
  part: Part;
  tone?: Tone;
}
export interface PathShape extends Tag {
  segs: Seg[];
  w: number;
  fill: "none" | Fill;
  part: Part;
  tone?: Tone;
  /** The xylophone bar this stroke is the key of. */
  bar?: number;
}
export interface TextShape extends Tag {
  x: number;
  y: number;
  size: number;
  text: string;
  part: Part;
  anchor: "start" | "middle" | "end";
  tone?: Tone;
}
export interface SkeletonModel {
  lines: Line[];
  circles: Circle[];
  ellipses: Ellipse[];
  paths: PathShape[];
  texts: TextShape[];
  /** The skull's centre (the head turns around its x). */
  head: { x: number; y: number };
  /** The way the jaw drops (a unit vector), and its hinge for a side view. */
  jaw: { ax: number; ay: number; hx: number; hy: number; side: boolean };
  /** Where the belt's engraving goes. */
  plaque: { x: number; y: number };
  headView: View;
  /** The body is seen side-on (drawn as nearly one line). */
  side: boolean;
  /** The joints of the chunky cartoon body drawn under the bones (requirements 24.17). */
  body?: BodyInfo;
}

export type View = "front" | "back" | "side";
export interface Stance {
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

/** The contestant, as far as the drawing needs it (requirements 19). */
export interface SkeletonCast {
  quirks: readonly string[];
  number: number;
  card: "pinned" | "held";
  prop: string | null;
  /** The kind (requirements 21). Left out, or not a known kind, it is a skeleton. */
  kind?: string;
  /** Makes individuals of one kind differ (0 to 999). */
  variant?: number;
}

export interface BuildOptions {
  mood?: Mood;
  gaze?: Gaze;
  gesture?: Gesture;
  /** The sockets shift down toward the button (0 to 1). */
  look?: number;
  /** Finger bones held up on the right hand (0 to 4). Default: all four, spread. */
  fingers?: number;
  /** The contestant. Left out, the skeleton is drawn plain. */
  cast?: SkeletonCast;
  /** The sockets glance toward one of its own quirks: x and y each -1, 0 or 1 (requirements 19.31). */
  peek?: { x: number; y: number };
  /**
   * The tag team's athlete (requirements 22.22): the directions of the arms and thighs come from joints instead of a fixed pose. It
   * stands in for the pose when no mood and no gesture is on. Every number is made finite and kept inside a turn.
   */
  stance?: Stance;
}

/** Arms for the gestures. The right arm (screen right) does the work. */
const GESTURE_STANCES: Record<Gesture, Stance> = {
  point: { view: "front", upper: [34, 12], fore: [28, 8], legs: [9, 9] },
  listen: { view: "front", upper: [150, 14], fore: [250, 8], legs: [9, 9] },
  count: { view: "front", upper: [172, 14], fore: [176, 8], legs: [9, 9] },
};

/** A stance made of joints: every direction finite (a bad one stands straight down), always the front view. */
function safeStance(s: Stance): Stance {
  const a = (n: number): number => (Number.isFinite(n) ? clamp(n, -360, 360) : 0);
  return { view: "front", upper: [a(s.upper[0]), a(s.upper[1])], fore: [a(s.fore[0]), a(s.fore[1])], legs: [a(s.legs[0]), a(s.legs[1])], ...(s.wide === undefined ? {} : { wide: clamp(finite(s.wide, 1), 0.8, 1.2) }) };
}

/** `pride` is clamped to 0..1. An unknown pose is drawn as the first. */
export function buildSkeleton(poseId: string, pride: number, opts: BuildOptions = {}): SkeletonModel {
  const mood = opts.mood ?? "pose";
  // a mood wins over a gesture; a gesture wins over the pose
  const st = mood !== "pose" ? MOOD_STANCES[mood] : opts.gesture ? GESTURE_STANCES[opts.gesture] : opts.stance ? safeStance(opts.stance) : (STANCES[poseId] ?? STANCES["front-double-biceps"]!);
  const lookDy = 2.4 * clamp(finite(opts.look ?? 0, 0), 0, 1);
  const peekX = 2.4 * clamp(Math.round(finite(opts.peek?.x ?? 0, 0)), -1, 1);
  const peekY = 2.4 * clamp(Math.round(finite(opts.peek?.y ?? 0, 0)), -1, 1);
  const fingers = opts.fingers === undefined ? undefined : clamp(Math.floor(finite(opts.fingers, 0)), 0, 4);
  const p = clamp(finite(pride, 0), 0, 1);
  const view = st.view;
  const headView: View = mood === "back" ? "back" : opts.gaze === "viewer" ? "front" : opts.gaze === "away" ? "back" : view;
  const side = view === "side";
  const cast = opts.cast;
  const quirkIds = new Set((cast?.quirks ?? []).filter(isQuirkId));
  const unevenArms = quirkIds.has("uneven-arms");
  const noFinger = quirkIds.has("missing-finger");
  const kind: Kind = cast && isKind(cast.kind) ? cast.kind : "skeleton";
  const variant = Math.abs(Math.floor(finite(cast?.variant ?? 0, 0))) % 1000;
  // the monster's limbs do not match: one arm long and thick, one short and thin, sometimes one leg longer (requirements 21.9)
  const limbs = kind === "monster" ? monsterLimbs(variant, side) : null;

  const lines: Line[] = [];
  const circles: Circle[] = [];
  const ellipses: Ellipse[] = [];
  const paths: PathShape[] = [];
  const texts: TextShape[] = [];
  /** While a quirk, prop, act or card is drawn, its shapes carry its name. */
  let curQ: string | undefined;
  const tag = (ex: Extra): Extra => (curQ === undefined ? ex : { ...ex, q: curQ });

  // Every coordinate goes through these two, so nothing can leave the view box.
  const kx = (n: number): number => r1(clamp(finite(n, CX), 1, VIEW_W - 1));
  const ky = (n: number): number => r1(clamp(finite(n, 1), 1, VIEW_H - 1));
  const line = (x1: number, y1: number, x2: number, y2: number, w: number, part: Part, ex: Extra = {}): void => {
    lines.push({ x1: kx(x1), y1: ky(y1), x2: kx(x2), y2: ky(y2), w, part, ...tag(ex) });
  };
  const ring = (cx: number, cy: number, r: number, part: Part, fill: Fill = "plate", ex: Extra = {}): void => {
    circles.push({ cx: kx(cx), cy: ky(cy), r: r1(r), fill, part, ...tag(ex) });
  };
  const oval = (cx: number, cy: number, rx: number, ry: number, rot: number, part: Part, fill: Fill, ex: Extra = {}): void => {
    ellipses.push({ cx: kx(cx), cy: ky(cy), rx: r1(rx), ry: r1(ry), rot: r1(rot), fill, part, ...tag(ex) });
  };
  const M = (x: number, y: number): Seg => ["M", kx(x), ky(y)];
  const L = (x: number, y: number): Seg => ["L", kx(x), ky(y)];
  const Q = (cx: number, cy: number, x: number, y: number): Seg => ["Q", kx(cx), ky(cy), kx(x), ky(y)];
  const Z: Seg = ["Z"];
  const path = (part: Part, w: number, fill: PathShape["fill"], segs: Seg[], bar?: number, ex: Extra = {}): void => {
    paths.push({ part, w, fill, segs, ...(bar === undefined ? {} : { bar }), ...tag(ex) });
  };
  const text = (x: number, y: number, size: number, str: string, part: Part, anchor: "start" | "middle" | "end" = "middle", ex: Extra = {}): void => {
    texts.push({ x: kx(x), y: ky(y), size, text: str, part, anchor, ...tag(ex) });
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
      // in "Most muscular" one rib pops out and is tucked back (the plate moves it)
      const pop: Extra = poseId === "most-muscular" && i === 5 && s === 1 ? { fx: "pop", prm: [CX + 3, y0 + 8] } : {};
      path("ribs", 2.2, "none", [M(CX + s * 3, y0), Q(CX + s * hw * 1.12, y0 - 3, CX + s * hw, y0 + 8), Q(CX + s * hw * 0.92, y0 + 16, CX + s * endX, y0 + 15)], RIB_PAIRS - 1 - i, pop);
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
  const armAt: Record<number, Limb> = {};
  for (const [s, i] of sides) {
    const shoulder = { x: CX + s * sx, y: sy };
    const ua = rad(st.upper[i]!);
    const fa = rad(st.fore[i]!);
    const stretch = unevenArms && s === -1 ? 1.4 : (limbs?.arm[i!] ?? 1);
    const thick = limbs?.armW[i!] ?? 1;
    const elbow = { x: shoulder.x + s * Math.sin(ua) * 44 * stretch, y: shoulder.y + Math.cos(ua) * 44 * stretch };
    const wrist = { x: elbow.x + s * Math.sin(fa) * 38 * stretch, y: elbow.y + Math.cos(fa) * 38 * stretch };
    armAt[s] = { a: shoulder, b: elbow, c: wrist };
    longBone(shoulder.x, shoulder.y, elbow.x, elbow.y, 3.6 * thick, 5.2 * thick, 4.4 * thick, "arms");
    const len = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) || 1;
    const dx = (wrist.x - elbow.x) / len;
    const dy = (wrist.y - elbow.y) / len;
    const nx = -dy;
    const ny = dx;
    line(elbow.x + nx * 1.5, elbow.y + ny * 1.5, wrist.x + nx * 1.2, wrist.y + ny * 1.2, 2.2 * thick, "arms");
    line(elbow.x - nx * 1.5, elbow.y - ny * 1.5, wrist.x - nx * 1.2, wrist.y - ny * 1.2, 2.2 * thick, "arms");
    knob(wrist.x, wrist.y, 3.2, nx, ny, "arms");
    // the quirk "missing finger" draws a bigger left hand of its own (client/quirkdraw.ts)
    if (noFinger && s === -1) {
      ring(shoulder.x, shoulder.y, 3.2, "arms", "bone");
      continue;
    }
    const palm = { x: wrist.x + dx * 4, y: wrist.y + dy * 4 };
    ring(palm.x, palm.y, 3, "arms");
    const digits = [[-0.17, 6, 5], [0.16, 5.6, 4.6], [-0.5, 5, 4], [0.95, 4, 3]] as const;
    digits.forEach(([spread, a, b], n) => {
      // on the right hand the gestures choose how many finger bones are up; the others are curled to the palm
      const up = s === 1 && fingers !== undefined ? n < fingers : true;
      const stretchF = s === 1 && fingers === 1 ? 1.6 : 1;
      const ang = fa + spread;
      if (!up) {
        line(palm.x, palm.y, palm.x + s * Math.sin(ang) * 2.2, palm.y + Math.cos(ang) * 2.2, 1.4, "arms");
        return;
      }
      const f1 = { x: palm.x + s * Math.sin(ang) * a * stretchF, y: palm.y + Math.cos(ang) * a * stretchF };
      const f2 = { x: f1.x + s * Math.sin(ang + 0.2) * b * stretchF, y: f1.y + Math.cos(ang + 0.2) * b * stretchF };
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
  const legAt: Record<number, Limb> = {};
  const hipY = pelvis.y + 14;
  const hipX = side ? 6 : 15;
  for (const [s, i] of sides) {
    const hip = { x: CX + s * hipX, y: hipY };
    const ta = rad(st.legs[i]!);
    const lk = limbs?.leg[i!] ?? 1;
    const knee = { x: hip.x + s * Math.sin(ta) * 58 * lk, y: hip.y + Math.cos(ta) * 58 * lk };
    const sa = rad(st.legs[i]! * 0.4);
    const ankle = { x: knee.x + s * Math.sin(sa) * 56 * lk, y: knee.y + Math.cos(sa) * 56 * lk };
    legAt[s] = { a: hip, b: knee, c: ankle };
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
  const at = (dx: number, dy: number): P => {
    const a = rad(tilt);
    return { x: neck.x + dx * Math.cos(a) - dy * Math.sin(a), y: neck.y - headUp + dx * Math.sin(a) + dy * Math.cos(a) };
  };
  const pt = (dx: number, dy: number): Seg => M(at(dx, dy).x, at(dx, dy).y);
  const pl = (dx: number, dy: number): Seg => L(at(dx, dy).x, at(dx, dy).y);
  const pq = (cdx: number, cdy: number, dx: number, dy: number): Seg => Q(at(cdx, cdy).x, at(cdx, cdy).y, at(dx, dy).x, at(dx, dy).y);
  const tooth = (dx: number, y1: number, y2: number, part: Part): void => line(at(dx, y1).x, at(dx, y1).y, at(dx, y2).x, at(dx, y2).y, 1.4, part);
  // the sockets are dark holes; when the skeleton looks down at the button they sit a little lower
  const hole = (dx: number, dy: number, r: number): void => ring(at(dx + peekX, dy + lookDy + peekY).x, at(dx + peekX, dy + lookDy + peekY).y, r, "skull", "dark");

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

  // ---- side-on the body is nearly one thin line: two-dimensional bone has almost nothing to show from the side.
  // The skull and jaw keep their profile. Nothing drawn after this (quirks, props, the card) is squashed.
  const sq = (x: number): number => r1(CX + (x - CX) * SIDE_SQUASH);
  const mx = (x: number): number => (side ? CX + (x - CX) * SIDE_SQUASH : x);
  if (side) {
    const body = (part: Part): boolean => part !== "skull" && part !== "jaw";
    for (const l of lines) if (body(l.part)) ((l.x1 = sq(l.x1)), (l.x2 = sq(l.x2)));
    for (const o of circles) if (body(o.part)) o.cx = sq(o.cx);
    for (const e of ellipses) if (body(e.part)) ((e.cx = sq(e.cx)), (e.rx = r1(e.rx * 0.5)));
    for (const s of paths) {
      if (!body(s.part)) continue;
      s.segs = s.segs.map((g): Seg => (g[0] === "Z" ? g : g[0] === "Q" ? ["Q", sq(g[1]), g[2], sq(g[3]), g[4]] : [g[0], sq(g[1]), g[2]]));
    }
  }

  // ---- the contestant: quirks, prop, the act of the pose, the number card (requirements 19)
  const mapP = (q: P): P => ({ x: mx(q.x), y: q.y });
  const mapLimb = (l: Limb | undefined): Limb => (l ? { a: mapP(l.a), b: mapP(l.b), c: mapP(l.c) } : { a: { x: CX, y: 100 }, b: { x: CX, y: 140 }, c: { x: CX, y: 180 } });
  const ctx: QCtx = {
    cx: CX,
    side,
    headView,
    neck,
    pelvis,
    puff,
    arm: (s) => mapLimb(armAt[s]),
    leg: (s) => mapLimb(legAt[s]),
    at,
    line,
    ring,
    oval,
    path: (part, wd, fill, segs, ex = {}) => path(part, wd, fill, segs, undefined, ex),
    text,
    M,
    L,
    Q,
    Z,
  };
  if (cast) {
    // what the X-ray shows of a mummy, a werewolf or a monster: over the bones, under the quirks (requirements 21)
    if (kind !== "skeleton") {
      curQ = "kind";
      drawKind(kind, ctx, { variant, unwind: unwindOf(Math.max(0, POSES.findIndex((p) => p.id === poseId))), quirks: quirkIds, limbs });
    }
    for (const id of quirkIds) {
      curQ = id;
      if (isMonsterQuirkId(id)) drawMonsterQuirk(id, ctx);
      else drawQuirk(id, ctx);
    }
    if (cast.prop !== null && ["shaker", "towel", "oil"].includes(cast.prop)) {
      curQ = `prop:${cast.prop}`;
      drawProp(cast.prop, ctx);
    } else if (cast.prop === "canopic" && kind === "mummy") {
      curQ = "prop:canopic";
      drawCanopic(ctx);
    }
    // the fool's act of the three poses is the skeleton's own
    if (kind === "skeleton") {
      curQ = "act";
      drawAct(poseId, ctx);
    }
    curQ = "card";
    drawCard(cast.number, cast.card, ctx);
    curQ = undefined;
  }

  const a = rad(tilt);
  return {
    lines,
    circles,
    ellipses,
    paths,
    texts,
    head: { x: r1(c.x), y: r1(c.y) },
    jaw: { ax: r1(-Math.sin(a) * 100) / 100, ay: r1(Math.cos(a) * 100) / 100, hx: r1(hinge.x), hy: r1(hinge.y), side: headView === "side" },
    plaque: { x: CX, y: r1(by + 5.6) },
    headView,
    side,
    // the joints the chunky body is drawn from (client/costumebody.ts): the same ones the bones use
    body: {
      kind,
      cx: CX,
      neck: { x: neck.x, y: neck.y },
      pelvis: { x: pelvis.x, y: pelvis.y },
      head: { x: neck.x, y: neck.y - HEAD_R },
      arms: [ctx.arm(1), ctx.arm(-1)],
      legs: [ctx.leg(1), ctx.leg(-1)],
      side,
      front: headView === "front",
    },
  };
}

// The party look (requirements 24.17): the costume's colours are tokens that a class on the drawing (`k-skeleton`, `k-mummy`, ...) sets in hall.html.
const FILLS: Record<Fill, string> = { bone: "var(--fig-bone)", plate: "var(--fig-body)", dark: "var(--outline)", tint: "var(--fig-tint)", hot: "var(--fig-hot)", gold: "var(--fig-gold)", none: "none" };
const TONES: Record<Tone, string> = { hot: "var(--fig-hot)", gold: "var(--fig-gold)", void: "var(--outline)", tint: "var(--fig-tint)" };
/** The figures are chunky: every stroke is a quarter wider than the model says, and sits on a near-black outline copy of itself. */
const CHUNK = 1.35;
/** The skeleton suit's bones are a bold white print on the black body: more than twice as wide as the model draws them. */
const PRINT = 2.1;
const sw = (w: number, k = CHUNK): number => Math.round(w * k * 100) / 100;
/** How much wider than the stroke its outline copy is: a thin detail gets a thinner outline, so that it stays a detail. */
const outlineExtra = (w: number): number => (w >= 2 ? 4 : 2.4);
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
const safeWord = (s: string): string => s.replace(/[^a-z0-9:-]/gi, "");
/** The marks a shape carries for the tests and for the plate: its quirk, its motion and the motion's numbers. */
const marks = (s: Tag & { tone?: Tone }, strokeOnly = true): string =>
  `${s.q !== undefined ? ` data-q="${safeWord(s.q)}"` : ""}${s.fx !== undefined ? ` data-fx="${safeWord(s.fx)}"` : ""}${s.prm !== undefined ? ` data-p="${s.prm.filter(Number.isFinite).join(" ")}"` : ""}${strokeOnly && s.tone !== undefined ? ` stroke="${TONES[s.tone]}"` : ""}`;
/** Words in the SVG are our own fixed labels and digits: anything else is dropped. */
const safeText = (s: string): string => s.replace(/[^A-Za-z0-9 '.\-]/g, "");

/** SVG text for the model. Colours are the page's CSS variables. The groups carry `data-g`. */
export function renderSkeleton(model: SkeletonModel, label: string): string {
  const safe = label.replace(/[&<>"]/g, "");
  const out: Record<string, string[]> = { legs: [], torso: [], arms: [], belt: [], head: [], jaw: [] };
  // the outline copies of each group: written before its shapes, with no data-* marks, so that every count of marks stays as it was
  const under: Record<string, string[]> = { legs: [], torso: [], arms: [], belt: [], head: [], jaw: [] };
  const glows: string[] = [];
  const OUT = `stroke="var(--outline)" fill="none"`;
  // The chunky body (client/costumebody.ts) is the costume; the bones are its print. In the skeleton suit the bones are the bold white
  // print on the black body (the skull is the body's own head). In the other suits the bones are not shown (they stay in the
  // drawing, hidden, with the marks the plate and the tests read), and the kind's own skull and tail are replaced by the body's.
  const hasBody = model.body !== undefined;
  const kindName = model.body?.kind ?? "skeleton";
  const hidden = (s: { q?: string; part: Part }): boolean =>
    hasBody && ((s.q === undefined && (kindName !== "skeleton" || s.part === "skull" || s.part === "jaw")) || (s.q === "kind" && (s.part === "skull" || s.part === "jaw" || (kindName === "werewolf" && s.part === "pelvis"))));
  const hide = (s: { q?: string; part: Part }): string => (hidden(s) ? ` visibility="hidden"` : "");
  /** How much wider than the model a shape is drawn: the skeleton's bones are a bold print. */
  const kf = (s: { q?: string }): number => (hasBody && kindName === "skeleton" && s.q === undefined ? PRINT : CHUNK);
  /** A short fine stroke of a kind's overlay (fur) keeps no outline of its own: thirty black scribbles would hide it. */
  const fine = (s: { q?: string; w: number }): boolean => s.q === "kind" && s.w < 1.7;
  for (const e of model.ellipses) {
    const g = GROUPS[e.part];
    if (!hidden(e)) under[g]!.push(`<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="rotate(${e.rot} ${e.cx} ${e.cy})" stroke-width="${sw(1.6, kf(e)) + outlineExtra(1.6)}" ${OUT}/>`);
    out[g]!.push(`<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="rotate(${e.rot} ${e.cx} ${e.cy})" stroke-width="${sw(1.6, kf(e))}" fill="${FILLS[e.fill]}"${marks(e)}${hide(e)}/>`);
  }
  for (const s of model.paths) {
    const d = dOf(s.segs);
    const g = GROUPS[s.part];
    if (s.tone !== "void" && !hidden(s) && !fine(s)) under[g]!.push(`<path d="${d}" stroke-width="${sw(s.w, kf(s)) + outlineExtra(s.w)}" ${OUT}/>`);
    out[g]!.push(`<path d="${d}" stroke-width="${sw(s.w, kf(s))}" fill="${s.fill === "none" ? "none" : FILLS[s.fill]}"${s.bar !== undefined ? ` data-bar="${s.bar}"` : ""}${marks(s)}${hide(s)}/>`);
    if (s.bar !== undefined) glows.push(`<path class="glow" data-bar="${s.bar}" d="${d}" stroke-width="${s.w + 3.4}"${marks({ ...(s.fx === undefined ? {} : { fx: s.fx }), ...(s.prm === undefined ? {} : { prm: s.prm }) })}/>`);
  }
  for (const l of model.lines) {
    const g = GROUPS[l.part];
    if (l.tone !== "void" && !hidden(l) && !fine(l)) under[g]!.push(`<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke-width="${sw(l.w, kf(l)) + outlineExtra(l.w)}" ${OUT}/>`);
    out[g]!.push(`<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke-width="${sw(l.w, kf(l))}"${marks(l)}${hide(l)}/>`);
  }
  for (const c of model.circles) {
    const g = GROUPS[c.part];
    if (!hidden(c)) under[g]!.push(`<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" stroke-width="${sw(1.5, kf(c)) + outlineExtra(1.5)}" ${OUT}/>`);
    out[g]!.push(`<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" stroke-width="${sw(1.5, kf(c))}" fill="${FILLS[c.fill]}"${marks(c)}${hide(c)}/>`);
  }
  for (const t of model.texts) {
    const fill = t.tone === "void" ? "var(--outline)" : t.tone === "hot" ? "var(--fig-hot)" : "var(--fig-mute)";
    out[GROUPS[t.part]]!.push(`<text x="${t.x}" y="${t.y}" font-size="${t.size}" text-anchor="${t.anchor}" font-weight="${t.tone === "void" ? 700 : 400}" stroke="none" fill="${fill}"${marks(t, false)}>${safeText(t.text)}</text>`);
  }
  out.torso!.push(...glows);
  const g = (name: string, body: string[], extra = ""): string => `<g data-g="${name}"${extra}>${[...(under[name] ?? []), ...body].join("")}</g>`;
  const head = g("head", [...out.head!, g("jaw", out.jaw!)]);
  const plaque = `<text data-engrave x="${model.plaque.x}" y="${model.plaque.y}" text-anchor="middle" font-size="5.6" font-weight="700" stroke="none" fill="var(--outline)"></text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${safe}" fill="none" stroke="var(--fig-bone)" stroke-linecap="round" stroke-linejoin="round">`,
    `<g data-g="fig">`,
    model.body ? bodySvg(model.body) : "",
    g("legs", out.legs!),
    g("torso", out.torso!),
    g("arms", out.arms!),
    g("belt", [...out.belt!, plaque]),
    head,
    `</g></svg>`,
  ].join("");
}
