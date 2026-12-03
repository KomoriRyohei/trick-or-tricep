/**
 * The skeleton, drawn in ink strokes: bones as lines, small joints, a skull with empty sockets. `buildSkeleton` is pure and
 * returns shapes; `renderSkeleton` turns them into SVG text (made only from numbers, never from visitor text).
 * It is the content of the game, a bodybuilder, not a mascot. It poses; as the belt's score rises ("pride", 0 to 1)
 * it puffs its ribcage and tilts its skull up.
 */
export const VIEW_W = 240;
export const VIEW_H = 320;
const CX = VIEW_W / 2;

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Stroke width. */
  w: number;
}
export interface Circle {
  cx: number;
  cy: number;
  r: number;
  /** Filled with ink (an empty socket, a vertebra). Otherwise a ring (a joint). */
  solid: boolean;
}
export interface Ellipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Degrees. */
  rot: number;
}
export interface SkeletonModel {
  lines: Line[];
  circles: Circle[];
  ellipses: Ellipse[];
}

type View = "front" | "back" | "side";
interface Stance {
  view: View;
  /** Direction of the upper arm and the forearm in degrees from straight down, right then left. 90 is level, 180 is up. */
  upper: [number, number];
  fore: [number, number];
  /** The thighs' angle from straight down, right then left. */
  legs: [number, number];
  /** Shoulder width factor. */
  wide?: number;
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

const rad = (deg: number): number => (deg * Math.PI) / 180;
const r1 = (n: number): number => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** `pride` is clamped to 0..1. An unknown pose is drawn as the first. */
export function buildSkeleton(poseId: string, pride: number): SkeletonModel {
  const st = STANCES[poseId] ?? STANCES["front-double-biceps"]!;
  const p = clamp(Number.isFinite(pride) ? pride : 0, 0, 1);
  const lines: Line[] = [];
  const circles: Circle[] = [];
  const ellipses: Ellipse[] = [];
  const bone = (x1: number, y1: number, x2: number, y2: number, w = 3): void => {
    lines.push({ x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), w });
  };
  const joint = (cx: number, cy: number, r = 3.4): void => {
    circles.push({ cx: r1(cx), cy: r1(cy), r, solid: false });
  };

  const side = st.view === "side";
  const w = (side ? 0.4 : 1) * (st.wide ?? 1);
  const puff = 1 + 0.25 * p;
  const lift = 3 * p;
  const neck = { x: CX, y: 80 - lift };
  const pelvis = { x: CX, y: 172 };

  // spine, with a vertebra every 9 units
  bone(neck.x, neck.y, pelvis.x, pelvis.y, 3.4);
  for (let y = neck.y + 6; y < pelvis.y - 2; y += 9) circles.push({ cx: CX, cy: r1(y), r: st.view === "back" ? 2.6 : 1.7, solid: true });

  // ribs: six pairs that bow out, widest in the middle, and puff with pride
  for (let i = 0; i < 6; i++) {
    const y = neck.y + 14 + i * 9;
    const hw = (14 + 13 * Math.sin((Math.PI * (i + 1)) / 7)) * puff * w;
    for (const s of [1, -1]) {
      bone(CX, y, CX + s * hw, y + 4, 2.2);
      bone(CX + s * hw, y + 4, CX + s * hw * 0.8, y + 11, 2.2);
    }
  }
  // breastbone (front only)
  if (st.view === "front") bone(CX, neck.y + 12, CX, neck.y + 62, 2);

  // collarbone, shoulders, arms
  const sx = 36 * w;
  const sy = 92 - lift;
  const sides: [number, number][] = [[1, 0], [-1, 1]];
  for (const [s, i] of sides) {
    const shoulder = { x: CX + s * sx, y: sy };
    bone(neck.x, neck.y + 4, shoulder.x, shoulder.y, 3);
    joint(shoulder.x, shoulder.y);
    const ua = rad(st.upper[i]!);
    const fa = rad(st.fore[i]!);
    const elbow = { x: shoulder.x + s * Math.sin(ua) * 42, y: shoulder.y + Math.cos(ua) * 42 };
    const hand = { x: elbow.x + s * Math.sin(fa) * 38, y: elbow.y + Math.cos(fa) * 38 };
    bone(shoulder.x, shoulder.y, elbow.x, elbow.y, 3.2);
    joint(elbow.x, elbow.y);
    bone(elbow.x, elbow.y, hand.x, hand.y, 2.6);
    circles.push({ cx: r1(hand.x), cy: r1(hand.y), r: 4.2, solid: false });
    // three finger bones
    for (const spread of [-0.35, 0, 0.35]) {
      const fd = fa + spread;
      bone(hand.x, hand.y, hand.x + s * Math.sin(fd) * 9, hand.y + Math.cos(fd) * 9, 1.4);
    }
  }

  // pelvis and legs
  const hw = side ? 8 : 17;
  bone(CX - hw, pelvis.y + 4, CX + hw, pelvis.y + 4, 3.4);
  bone(CX, pelvis.y, CX - hw, pelvis.y + 4, 2.6);
  bone(CX, pelvis.y, CX + hw, pelvis.y + 4, 2.6);
  for (const [s, i] of sides) {
    const hip = { x: CX + s * hw, y: pelvis.y + 4 };
    const ta = rad(st.legs[i]!);
    const knee = { x: hip.x + s * Math.sin(ta) * 62, y: hip.y + Math.cos(ta) * 62 };
    const sa = rad(st.legs[i]! * 0.4);
    const foot = { x: knee.x + s * Math.sin(sa) * 60, y: knee.y + Math.cos(sa) * 60 };
    joint(hip.x, hip.y, 4);
    bone(hip.x, hip.y, knee.x, knee.y, 3.6);
    joint(knee.x, knee.y, 4);
    bone(knee.x, knee.y, foot.x, foot.y, 3);
    bone(foot.x, foot.y, foot.x + (side ? 14 : s * 12), foot.y + 1, 2.6);
  }

  // skull, tilted up with pride around the base of the neck
  const tilt = -8 * p;
  const at = (dx: number, dy: number): { x: number; y: number } => {
    const a = rad(tilt);
    return { x: neck.x + dx * Math.cos(a) - dy * Math.sin(a), y: neck.y + dx * Math.sin(a) + dy * Math.cos(a) };
  };
  const head = at(0, -38);
  ellipses.push({ cx: r1(head.x), cy: r1(head.y), rx: side ? 15 : 18, ry: 20, rot: r1(tilt) });
  const jawA = at(side ? -4 : -9, -20);
  const jawB = at(side ? 12 : 9, -20);
  const chin = at(side ? 6 : 0, -9);
  bone(jawA.x, jawA.y, chin.x, chin.y, 2.4);
  bone(jawB.x, jawB.y, chin.x, chin.y, 2.4);
  const nk = at(0, -12);
  bone(neck.x, neck.y, nk.x, nk.y, 3);
  if (st.view === "back") {
    const top = at(0, -57);
    const low = at(0, -22);
    bone(top.x, top.y, low.x, low.y, 1.2); // the seam at the back of the skull
  } else {
    for (const dx of side ? [5] : [-7, 7]) {
      const s = at(dx, -40);
      circles.push({ cx: r1(s.x), cy: r1(s.y), r: 4.6, solid: true });
    }
    const n1 = at(side ? 10 : -2, -31);
    const n2 = at(side ? 13 : 2, -27);
    bone(n1.x, n1.y, n2.x, n2.y, 1.6);
    for (const dx of side ? [3, 6, 9] : [-5, -2.5, 0, 2.5, 5]) {
      const t1 = at(dx, -17);
      const t2 = at(dx, -13);
      bone(t1.x, t1.y, t2.x, t2.y, 1.4);
    }
  }

  // keep everything on the page, whatever pose or pride came in
  const keep = (n: number, max: number): number => r1(clamp(n, 1, max - 1));
  return {
    lines: lines.map((l) => ({ ...l, x1: keep(l.x1, VIEW_W), y1: keep(l.y1, VIEW_H), x2: keep(l.x2, VIEW_W), y2: keep(l.y2, VIEW_H) })),
    circles: circles.map((c) => ({ ...c, cx: keep(c.cx, VIEW_W), cy: keep(c.cy, VIEW_H) })),
    ellipses: ellipses.map((e) => ({ ...e, cx: keep(e.cx, VIEW_W), cy: keep(e.cy, VIEW_H) })),
  };
}

/** SVG text for the model. Only numbers go in. Colours are the page's CSS variables. */
export function renderSkeleton(model: SkeletonModel, label: string): string {
  const safe = label.replace(/[&<>"]/g, "");
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${safe}" fill="none" stroke="var(--ink)" stroke-linecap="round" stroke-linejoin="round">`];
  for (const e of model.ellipses) parts.push(`<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="rotate(${e.rot} ${e.cx} ${e.cy})" stroke-width="3" fill="var(--paper)"/>`);
  for (const l of model.lines) parts.push(`<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke-width="${l.w}"/>`);
  for (const c of model.circles) parts.push(`<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" stroke-width="1.6" ${c.solid ? 'fill="var(--ink)"' : 'fill="var(--paper)"'}/>`);
  parts.push("</svg>");
  return parts.join("");
}
