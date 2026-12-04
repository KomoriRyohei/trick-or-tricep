/**
 * The drawings of the other contestants (requirements 21): what an X-ray shows of a mummy, a werewolf and a made monster, their
 * quirks, and the mummy's canopic jars. Pure, like quirkdraw.ts: everything goes through the helpers of the `QCtx` that
 * `buildSkeleton` hands over, so the shapes follow every stance, mood and gesture, and the builder tags each of them.
 * Same plate, same bone-light: wrappings, fur and stitches are strokes of the same kind. ONE warm metal tone (gold) is for bolts,
 * plates, amulets and the scarab only. No ghosts, no text but the card's digits, nothing cute.
 * Every quirk is at least 34 units across, whatever the pose: it hangs on an anchor that is kept inside the plate (`hold`), and it
 * contains a stroke that has a fixed direction or a fixed length, so a limb that points the wrong way cannot shrink it.
 */
import { stream } from "../shared/seed.ts";
import type { Kind } from "../shared/kinds.ts";
import type { Extra, Part } from "./skeleton.ts";
import { DIGITS, GOLD, HOT, TINT, VOID, along, box, poly, sparkle, turn, unit, type P, type QCtx } from "./quirkdraw.ts";

/** A point kept at least `r` units from every edge of the 240 x 320 drawing. */
const hold = (p: P, r: number): P => ({ x: Math.min(240 - r, Math.max(r, p.x)), y: Math.min(320 - r, Math.max(r, p.y)) });
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const num = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);

// ---- the monster's limbs: they do not match (requirements 21.9) ---------------------------------------------------------
/** Index 0 is the right limb (screen right), 1 the left, as in the builder. */
export interface MonsterLimbs {
  arm: [number, number];
  armW: [number, number];
  leg: [number, number];
  /** A block under the shorter foot corrects the legs. */
  block: boolean;
}

/**
 * Which arm is the long thick one, by how much, and whether the legs differ too, all from the contestant's `variant`.
 * Seen side-on the two arms are drawn alike: they finally look the same length (the monster's side-view gag).
 */
export function monsterLimbs(variant: number, side: boolean): MonsterLimbs {
  const v = Math.abs(Math.floor(num(variant))) % 1000;
  const bigK = [1.2, 1.28, 1.35][v % 3]!;
  const smallK = [0.8, 0.75, 0.7][Math.floor(v / 3) % 3]!;
  const rightBig = v % 2 === 0;
  const arm: [number, number] = side ? [1, 1] : rightBig ? [bigK, smallK] : [smallK, bigK];
  const armW: [number, number] = side ? [1, 1] : rightBig ? [1.5, 0.7] : [0.7, 1.5];
  const legs = Math.floor(v / 9) % 2 === 0;
  const rightLong = Math.floor(v / 18) % 2 === 0;
  const leg: [number, number] = legs ? (rightLong ? [1.06, 0.94] : [0.94, 1.06]) : [1, 1];
  return { arm, armW, leg, block: legs };
}

export interface KindOpts {
  variant: number;
  /** How far the mummy's loose bandage ends have unwound at this pose (shared/entrance.ts `unwindOf`). */
  unwind: number;
  quirks: ReadonlySet<string>;
  limbs: MonsterLimbs | null;
}

/** Half the width of the ribcage at height `y`, as the builder draws it (front view). */
function ribHw(c: QCtx, y: number): number {
  const t = clamp((y - (c.neck.y + 10)) / 64, 0, 1);
  return (12 + 20 * Math.sin((Math.PI * (t * 9 + 1.4)) / 11.6)) * c.puff;
}

/** A stitched seam from `a` to `b`: dashes along it, and a cross stitch over each one. */
function seam(c: QCtx, a: P, b: P, part: Part, dashes = 5): void {
  const u = unit(a, b);
  const n = { x: -u.y, y: u.x };
  for (let k = 0; k < dashes; k++) {
    const p = along(a, b, (k + 0.1) / dashes);
    const q = along(a, b, (k + 0.65) / dashes);
    c.line(p.x, p.y, q.x, q.y, 1.8, part, HOT);
    const m = along(p, q, 0.5);
    c.line(m.x - n.x * 2.4, m.y - n.y * 2.4, m.x + n.x * 2.4, m.y + n.y * 2.4, 1.2, part, HOT);
  }
}

/** A seam across a limb at `mid`, whose direction is `u`. */
function across(c: QCtx, mid: P, u: P, r: number, part: Part): void {
  const n = { x: -u.y, y: u.x };
  seam(c, { x: mid.x - n.x * r, y: mid.y - n.y * r }, { x: mid.x + n.x * r, y: mid.y + n.y * r }, part, 4);
}

/** A bolt of bright metal: a gold disc with a dark slot. */
function bolt(c: QCtx, p: P, part: Part): void {
  c.ring(p.x, p.y, 3.4, part, "gold", GOLD);
  c.line(p.x - 2, p.y, p.x + 2, p.y, 1.2, part, VOID);
  c.line(p.x, p.y - 2, p.x, p.y + 2, 1.2, part, VOID);
}

// ---- the kinds, as the X-ray shows them ---------------------------------------------------------------------------------
/** What the X-ray shows of a kind: drawn over the bones, under the quirks. The skeleton has nothing to add. */
export function drawKind(kind: Kind, c: QCtx, o: KindOpts): void {
  if (kind === "mummy") drawMummy(c, o);
  else if (kind === "werewolf") drawWolf(c, o);
  else if (kind === "monster") drawMonster(c, o);
}

/**
 * The mummy: layers of wrapping round every limb, the same width seen from any side, bands across the body and the skull, loose
 * ends that trail and unwind a little more with every pose, gold amulets in the chest, a few glints of resin. The pattern, the
 * thickness and the number of loose ends differ from one mummy to the next (`variant`).
 */
function drawMummy(c: QCtx, o: KindOpts): void {
  const v = Math.abs(Math.floor(num(o.variant))) % 1000;
  const pat = v % 3;
  const fat = 1 + 0.12 * (Math.floor(v / 3) % 3);
  const trails = 2 + (Math.floor(v / 9) % 2);
  const slant = pat === 1 ? 0 : 5;
  const { neck, pelvis, cx } = c;
  const bare = o.quirks.has("bare-arm");
  const hw = (y: number): number => (ribHw(c, clamp(y, neck.y + 10, neck.y + 74)) + 8) * fat;

  // the body: two outlines and bands across
  const ys: number[] = [];
  for (let y = neck.y + 6; y <= pelvis.y + 10; y += 14) ys.push(y);
  for (const s of [1, -1]) c.path("ribs", 1.3, "none", ys.map((y, i) => (i === 0 ? c.M(cx + s * hw(y), y) : c.L(cx + s * hw(y), y))));
  let flip = 1;
  for (let y = neck.y + 12; y < pelvis.y + 4; y += 9) {
    const w = hw(y);
    c.line(cx - w, y, cx + w, y + (pat === 1 ? 0 : 7 * flip), 1.4, "ribs", TINT);
    if (pat === 0) flip = -flip;
  }

  // every limb in layers: two outlines and bands across, slanted
  const wrap = (a: P, b: P, r: number, part: Part): void => {
    const u = unit(a, b);
    const n = { x: -u.y, y: u.x };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    c.line(a.x + n.x * r, a.y + n.y * r, b.x + n.x * r, b.y + n.y * r, 1.2, part);
    c.line(a.x - n.x * r, a.y - n.y * r, b.x - n.x * r, b.y - n.y * r, 1.2, part);
    for (let d = 5; d < len - 2; d += 7) {
      const p = { x: a.x + u.x * d, y: a.y + u.y * d };
      c.line(p.x - n.x * r, p.y - n.y * r, p.x + n.x * r + u.x * slant, p.y + n.y * r + u.y * slant, 1.3, part, TINT);
    }
  };
  for (const s of [1, -1] as const) {
    const A = c.arm(s);
    const L = c.leg(s);
    if (!(bare && s === -1)) {
      wrap(A.a, A.b, 8 * fat, "arms");
      wrap(A.b, A.c, 6 * fat, "arms");
    }
    wrap(L.a, L.b, 9 * fat, "legs");
    wrap(L.b, L.c, 7 * fat, "legs");
  }

  // the skull is wrapped too, with the sockets left open
  const z = c.at;
  const band = (x1: number, y1: number, x2: number, y2: number, part: Part): void => {
    const a = z(x1, y1);
    const b = z(x2, y2);
    c.line(a.x, a.y, b.x, b.y, 1.7, part, TINT);
  };
  band(-16, -51, 16, -46, "skull");
  band(-12, -56, 12, -54, "skull");
  band(-11, -14, 11, -11, "jaw");

  // loose ends that trail, and unwind a little more with every pose
  const U = clamp(num(o.unwind), 0.3, 1);
  const ends: { p: P; s: 1 | -1; part: Part }[] = [
    { p: c.arm(1).b, s: 1, part: "arms" },
    { p: c.arm(-1).c, s: -1, part: "arms" },
    { p: c.leg(-1).c, s: -1, part: "legs" },
  ];
  for (const { p, s, part } of ends.slice(0, trails)) {
    const drop = 22 + 66 * U;
    const end = { x: p.x + s * (8 + 22 * U), y: Math.min(298, p.y + drop) };
    c.path(part, 3.2, "none", [c.M(p.x, p.y), c.Q(p.x - s * 8, p.y + drop * 0.45, end.x, end.y)], HOT);
    c.line(end.x, end.y, end.x + s * 6, end.y + 2, 1.8, part, HOT);
    c.line(end.x, end.y, end.x + s * 2, end.y + 6, 1.8, part, HOT);
  }

  // amulets and a chain in the chest: the warm metal
  const ax = cx - 25;
  const ay = neck.y + 30;
  c.path("ribs", 1.2, "none", [c.M(cx - 3, neck.y + 4), c.Q(cx - 22, neck.y + 10, ax, ay - 6)], GOLD);
  poly(c, "ribs", 1.4, "gold", [{ x: ax, y: ay - 6 }, { x: ax + 5, y: ay }, { x: ax, y: ay + 6 }, { x: ax - 5, y: ay }], true, GOLD);
  c.ring(cx + 25, neck.y + 54, 3.6, "ribs", "gold", GOLD);
  c.line(cx + 25, neck.y + 58, cx + 25, neck.y + 67, 1.6, "ribs", GOLD);
  c.line(cx + 21, neck.y + 62, cx + 29, neck.y + 62, 1.6, "ribs", GOLD);

  // resin: a few short bright glints on the wrapping
  for (const s of [1, -1] as const) {
    const A = c.arm(s);
    const L = c.leg(s);
    const a = along(A.a, A.b, 0.35);
    const l = along(L.a, L.b, 0.4);
    c.line(a.x - 2, a.y + 3, a.x + 2, a.y - 3, 1.5, "arms", HOT);
    c.line(l.x - 2, l.y + 3, l.x + 2, l.y - 3, 1.5, "legs", HOT);
  }
}

/**
 * The werewolf: a wolf's skull with ears, a long muzzle and big canines; a tail of bones; claws; and fur as a fine haze of short
 * strokes round the outline. Six tufts lie on the floor of the plate; at every pose snap each flies from the outline and settles
 * again (the plate moves them, `fx: "tuft:i"`). The length and the tone of the haze differ from one werewolf to the next.
 */
function drawWolf(c: QCtx, o: KindOpts): void {
  const v = Math.abs(Math.floor(num(o.variant))) % 1000;
  const len = [3.2, 4.8, 6.4][v % 3]!;
  const tone: Extra = Math.floor(v / 3) % 2 === 0 ? TINT : HOT;
  const r = stream(v * 7919 + 17);
  const { neck, pelvis, cx } = c;

  const fur = (p: P, nx: number, ny: number, ux: number, uy: number, part: Part): void => {
    const L = len * (0.7 + 0.6 * r());
    c.line(p.x + nx, p.y + ny, p.x + nx * (L + 1) + ux * L * 0.4, p.y + ny * (L + 1) + uy * L * 0.4, 1.1, part, tone);
  };
  // the body's two edges
  for (let y = neck.y + 6; y < pelvis.y + 8; y += 6) {
    const hw = c.side ? 5 : ribHw(c, clamp(y, neck.y + 10, neck.y + 74)) + 2;
    fur({ x: cx - hw, y }, -1, 0.15, 0, 1, "ribs");
    fur({ x: cx + hw, y }, 1, 0.15, 0, 1, "ribs");
  }
  // the limbs
  const limbFur = (a: P, b: P, rr: number, part: Part): void => {
    const u = unit(a, b);
    const n = { x: -u.y, y: u.x };
    for (let t = 0.1; t < 1; t += 0.16) {
      const p = along(a, b, t);
      fur({ x: p.x + n.x * rr, y: p.y + n.y * rr }, n.x, n.y, u.x, u.y, part);
      fur({ x: p.x - n.x * rr, y: p.y - n.y * rr }, -n.x, -n.y, u.x, u.y, part);
    }
  };
  for (const s of [1, -1] as const) {
    const A = c.arm(s);
    const L = c.leg(s);
    limbFur(A.a, A.b, 5.5, "arms");
    limbFur(A.b, A.c, 4.5, "arms");
    limbFur(L.a, L.b, 6.5, "legs");
    limbFur(L.b, L.c, 5.5, "legs");
  }
  // round the skull
  const z = c.at;
  for (let k = 0; k < 9; k++) {
    const ang = Math.PI * (1.08 + (0.84 * k) / 8);
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const p0 = z(dx * 17.5, -40 + dy * 19);
    const p1 = z(dx * (17.5 + len * 0.9), -40 + dy * (19 + len * 0.9));
    c.line(p0.x, p0.y, p1.x, p1.y, 1.1, "skull", tone);
  }

  // tufts: they lie on the floor; the plate flies each one from the outline at every pose snap
  const floor = 300;
  const starts: P[] = [c.arm(1).b, c.arm(-1).b, c.leg(1).b, c.leg(-1).b, { x: cx + 24, y: neck.y + 40 }, { x: cx - 24, y: neck.y + 52 }];
  starts.forEach((s, i) => {
    const fx = cx + (i - 2.5) * 24 + (r() - 0.5) * 8;
    c.path("legs", 1.6, "none", [c.M(fx, floor), c.L(fx + 3, floor - 5), c.M(fx + 1, floor), c.L(fx + 7, floor - 3), c.M(fx - 1, floor), c.L(fx - 6, floor - 4)], { ...tone, fx: `tuft:${i}`, prm: [s.x - fx, s.y - floor] });
  });

  // the tail: a chain of bones (tucked away by the quirk "a tail it tries to tuck away", which draws it itself)
  if (!o.quirks.has("tucked-tail")) {
    const B = { x: cx + 3, y: pelvis.y + 18 };
    const C = { x: cx + 52, y: pelvis.y + 24 };
    const E = { x: cx + 66, y: pelvis.y + 62 };
    c.path("pelvis", 1.2, "none", [c.M(B.x, B.y), c.Q(C.x, C.y, E.x, E.y)]);
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const x = (1 - t) * (1 - t) * B.x + 2 * (1 - t) * t * C.x + t * t * E.x;
      const y = (1 - t) * (1 - t) * B.y + 2 * (1 - t) * t * C.y + t * t * E.y;
      const dx = 2 * (1 - t) * (C.x - B.x) + 2 * t * (E.x - C.x);
      const dy = 2 * (1 - t) * (C.y - B.y) + 2 * t * (E.y - C.y);
      c.oval(x, y, 4.6 - 0.4 * i, 3.2 - 0.2 * i, (Math.atan2(dy, dx) * 180) / Math.PI, "pelvis", "bone");
    }
  }

  // claws on the hands and on the feet
  for (const s of [1, -1] as const) {
    const A = c.arm(s);
    const d = unit(A.b, A.c);
    const n = { x: -d.y, y: d.x };
    const palm = { x: A.c.x + d.x * 4, y: A.c.y + d.y * 4 };
    for (const k of [-1, 0, 1]) {
      const a = { x: palm.x + d.x * 11 + n.x * k * 3.4, y: palm.y + d.y * 11 + n.y * k * 3.4 };
      c.line(a.x, a.y, a.x + d.x * 8 + n.x * k * 1.8, a.y + d.y * 8 + n.y * k * 1.8, 1.8, "arms", HOT);
    }
    const L = c.leg(s);
    const dir = c.side ? 1 : s;
    for (const k of [0, 1, 2]) c.line(L.c.x + dir * 14, L.c.y + 3.6 + k * 1.6, L.c.x + dir * 21, L.c.y + 5 + k * 2.4, 1.8, "legs", HOT);
  }

  // the wolf's skull: ears, a long muzzle, big canines (the builder's jaw drops with it)
  const tri = (pts: [number, number][], part: Part, fill: "tint" | "hot" | "dark" | "none", w = 1.6, ex?: Extra): void => poly(c, part, w, fill, pts.map(([x, y]) => z(x, y)), true, ex);
  const ln = (x1: number, y1: number, x2: number, y2: number, part: Part, w: number, ex?: Extra): void => {
    const a = z(x1, y1);
    const b = z(x2, y2);
    c.line(a.x, a.y, b.x, b.y, w, part, ex);
  };
  if (c.headView === "front") {
    tri([[-17, -50], [-21, -73], [-6, -57]], "skull", "tint");
    tri([[17, -50], [21, -73], [6, -57]], "skull", "tint");
    ln(-12, -46, -3, -43, "skull", 2.2);
    ln(12, -46, 3, -43, "skull", 2.2);
    tri([[-6, -34], [6, -34], [9, -17], [-9, -17]], "skull", "none");
    const nose = z(0, -28);
    c.oval(nose.x, nose.y, 4.4, 3, 0, "skull", "dark");
    tri([[-7, -20], [-3.5, -20], [-5.5, -8]], "skull", "hot", 1.2, HOT);
    tri([[7, -20], [3.5, -20], [5.5, -8]], "skull", "hot", 1.2, HOT);
    const j = [z(-10, -8), z(-8, 0), z(8, 0), z(10, -8)];
    c.path("jaw", 2.2, "plate", j.map((p, i) => (i === 0 ? c.M(p.x, p.y) : c.L(p.x, p.y))));
    tri([[-6, -8], [-3.5, -8], [-4.8, -17]], "jaw", "hot", 1.2, HOT);
    tri([[6, -8], [3.5, -8], [4.8, -17]], "jaw", "hot", 1.2, HOT);
  } else if (c.headView === "side") {
    tri([[-8, -54], [-13, -73], [3, -58]], "skull", "tint");
    tri([[12, -38], [34, -32], [34, -27], [14, -24]], "skull", "tint");
    const nose = z(34, -30);
    c.ring(nose.x, nose.y, 2.8, "skull", "dark");
    tri([[24, -27], [28, -27], [26, -17]], "skull", "hot", 1.2, HOT);
    const a = z(-2, -8);
    const b = z(28, -15);
    const d = z(31, -21);
    c.path("jaw", 2.2, "none", [c.M(a.x, a.y), c.L(b.x, b.y), c.L(d.x, d.y)]);
    tri([[20, -16], [23, -16.5], [21.5, -24]], "jaw", "hot", 1.2, HOT);
  } else {
    tri([[-16, -50], [-20, -73], [-5, -57]], "skull", "tint");
    tri([[16, -50], [20, -73], [5, -57]], "skull", "tint");
    ln(0, -12, -4, -4, "skull", 1.4, HOT);
    ln(3, -12, 2, -3, "skull", 1.4, HOT);
    ln(-3, -12, -8, -6, "skull", 1.4, HOT);
  }
}

/**
 * The made monster: bones that do not match (the builder draws one arm long and thick and the other short and thin, and
 * sometimes one leg longer, with a block under the shorter foot), stitches as dashed seams across every limb, bolts and plates of
 * bright metal, and a square skull with a plate. Which limbs mismatch differs from one monster to the next (`variant`).
 */
function drawMonster(c: QCtx, o: KindOpts): void {
  const { neck, pelvis, cx } = c;
  const z = c.at;
  // a square skull: flat top, straight sides, a plate with two rivets, a seam across the brow
  poly(c, "skull", 1.8, "none", [z(-18, -31), z(-18, -57), z(18, -57), z(18, -31)], false);
  poly(c, "skull", 1.6, "gold", [z(-12, -65), z(12, -65), z(12, -58), z(-12, -58)], true, GOLD);
  for (const dx of [-8.5, 8.5]) {
    const p = z(dx, -61.5);
    c.ring(p.x, p.y, 1.3, "skull", "dark");
  }
  seam(c, z(-16, -49), z(16, -46), "skull", 6);
  // bolts on the neck
  for (const s of [1, -1]) {
    const x = neck.x + s * 14;
    const y = neck.y - 1;
    c.line(neck.x + s * 5, y, x, y, 3.4, "spine", GOLD);
    c.ring(x + s * 2, y, 3.2, "spine", "gold", GOLD);
    c.ring(x + s * 2, y, 1.1, "spine", "dark");
  }
  sparkle(c, neck.x + 17, neck.y - 8, 8, "spine");
  // stitches across every limb, bolts at the elbows and knees, a plate on one shoulder
  for (const s of [1, -1] as const) {
    const A = c.arm(s);
    const L = c.leg(s);
    across(c, along(A.a, A.b, 0.5), unit(A.a, A.b), 8, "arms");
    across(c, along(A.b, A.c, 0.5), unit(A.b, A.c), 7, "arms");
    across(c, along(L.a, L.b, 0.5), unit(L.a, L.b), 9, "legs");
    across(c, along(L.b, L.c, 0.5), unit(L.b, L.c), 8, "legs");
    bolt(c, A.b, "arms");
    bolt(c, L.b, "legs");
  }
  const sh = c.arm(1).a;
  poly(c, "arms", 1.5, "gold", box(sh.x - 8, sh.y - 5, sh.x + 8, sh.y + 6), true, GOLD);
  c.ring(sh.x - 4.5, sh.y + 0.5, 1.1, "arms", "dark");
  c.ring(sh.x + 4.5, sh.y + 0.5, 1.1, "arms", "dark");
  seam(c, { x: cx - 22, y: pelvis.y - 12 }, { x: cx + 22, y: pelvis.y - 10 }, "pelvis", 6);
  // the legs do not match either: a block under the shorter foot
  if (o.limbs?.block) {
    const a = c.leg(1).c;
    const b = c.leg(-1).c;
    const diff = Math.abs(a.y - b.y);
    if (diff >= 3) {
      const f = a.y < b.y ? a : b;
      poly(c, "legs", 1.6, "tint", box(f.x - 10, f.y + 5, f.x + 10, f.y + 5 + diff), true, HOT);
    }
  }
}

// ---- the mummy's supplements ---------------------------------------------------------------------------------------------
/** Three canopic jars carried in and stood on the floor: a round lid, one with ears, one with a beak. */
export function drawCanopic(c: QCtx): void {
  const floor = 302;
  for (let i = 0; i < 3; i++) {
    const x = c.cx - 98 + i * 20;
    poly(c, "legs", 1.5, "tint", box(x - 7, floor - 26, x + 7, floor), true, HOT);
    c.ring(x, floor - 32, 6, "legs", "plate", HOT);
    c.line(x - 7, floor - 18, x + 7, floor - 18, 1.2, "legs", HOT);
    if (i === 1) {
      poly(c, "legs", 1.2, "hot", [{ x: x - 5, y: floor - 36 }, { x: x - 4, y: floor - 44 }, { x: x - 1, y: floor - 37 }], true, HOT);
      poly(c, "legs", 1.2, "hot", [{ x: x + 5, y: floor - 36 }, { x: x + 4, y: floor - 44 }, { x: x + 1, y: floor - 37 }], true, HOT);
    } else if (i === 2) {
      poly(c, "legs", 1.2, "hot", [{ x: x - 2, y: floor - 31 }, { x: x + 6, y: floor - 29 }, { x: x - 2, y: floor - 27 }], true, HOT);
    }
  }
}

// ---- the quirks of the other kinds ---------------------------------------------------------------------------------------
/** Draw one quirk of the mummy, the werewolf or the monster. An unknown id draws nothing. */
export function drawMonsterQuirk(id: string, c: QCtx): void {
  const { neck, pelvis, cx } = c;
  const z = c.at;
  switch (id) {
    // ---- the mummy
    case "sunglasses": {
      const ln = (a: P, b: P): void => c.line(a.x, a.y, b.x, b.y, 2.4, "skull", HOT);
      const lens = (dx: number, dy: number, rx: number, ry: number): void => {
        const p = z(dx, dy);
        c.oval(p.x, p.y, rx, ry, 0, "skull", "dark", HOT);
      };
      if (c.headView === "side") {
        lens(7, -41, 7, 6);
        ln(z(0, -41), z(-18, -41));
        ln(z(-18, -41), z(-24, -33));
      } else if (c.headView === "back") {
        ln(z(-17, -41), z(17, -41));
        ln(z(17, -41), z(24, -37));
        ln(z(-17, -41), z(-24, -37));
      } else {
        lens(-8.5, -40, 8.5, 6.5);
        lens(8.5, -40, 8.5, 6.5);
        ln(z(-1, -41), z(1, -41));
        ln(z(-17, -41), z(-25, -37));
        ln(z(17, -41), z(25, -37));
      }
      return;
    }
    case "dynasty-label": {
      // a tag on strings round the neck, with rules for writing nobody can read
      const x = cx;
      const y = neck.y + 18;
      c.line(x - 14, y - 10, x - 19, neck.y - 6, 1.6, "spine", HOT);
      c.line(x + 14, y - 10, x + 19, neck.y - 6, 1.6, "spine", HOT);
      poly(c, "spine", 1.6, "dark", box(x - 15, y - 10, x + 15, y + 10), true, HOT);
      c.ring(x, y - 6.5, 1.6, "spine", "plate");
      for (const o of [-1, 3, 7]) c.line(x - 10, y + o, x + 10 - (o === 7 ? 6 : 0), y + o, 1.4, "spine", HOT);
      return;
    }
    case "scarab-heart": {
      const x = cx + 12;
      const y = neck.y + 44;
      c.oval(x, y, 6.5, 9.5, 0, "ribs", "gold", GOLD);
      c.ring(x, y - 12, 3.6, "ribs", "gold", GOLD);
      c.line(x, y - 6, x, y + 8, 1.2, "ribs", VOID);
      for (const s of [1, -1]) {
        c.line(x + s * 5, y - 6, x + s * 19, y - 11, 2, "ribs", GOLD);
        c.line(x + s * 5, y + 6, x + s * 19, y + 12, 2, "ribs", GOLD);
        c.line(x + s * 6, y, x + s * 16, y + 1, 1.6, "ribs", GOLD);
      }
      sparkle(c, x + 12, y - 16, 9, "ribs");
      return;
    }
    case "wrapped-cat": {
      const x = cx - 24;
      const y = neck.y + 66;
      c.oval(x, y, 19, 9, -18, "ribs", "dark", HOT);
      for (const d of [-12, -4, 4, 12]) c.line(x + d - 3, y - 8, x + d + 3, y + 8, 1.4, "ribs", HOT);
      c.ring(x + 21, y - 8, 6, "ribs", "dark", HOT);
      poly(c, "ribs", 1.2, "hot", [{ x: x + 17, y: y - 12 }, { x: x + 19, y: y - 19 }, { x: x + 22, y: y - 13 }], true, HOT);
      poly(c, "ribs", 1.2, "hot", [{ x: x + 22, y: y - 13 }, { x: x + 26, y: y - 18 }, { x: x + 27, y: y - 10 }], true, HOT);
      c.path("ribs", 2, "none", [c.M(x - 19, y + 3), c.Q(x - 30, y - 6, x - 25, y - 14)], HOT);
      return;
    }
    case "bare-arm": {
      // the left arm is unwrapped to the bone: a bright bone with striations, and frayed cuffs
      const l = c.arm(-1);
      c.line(l.a.x, l.a.y, l.b.x, l.b.y, 6, "arms", HOT);
      c.line(l.b.x, l.b.y, l.c.x, l.c.y, 4.4, "arms", HOT);
      for (const t of [0.25, 0.5, 0.75]) {
        const p = along(l.a, l.b, t);
        const u = unit(l.a, l.b);
        c.line(p.x - u.y * 6, p.y + u.x * 6, p.x + u.y * 6, p.y - u.x * 6, 1.4, "arms", VOID);
      }
      c.ring(l.a.x, l.a.y, 5.4, "arms", "hot", HOT);
      c.ring(l.b.x, l.b.y, 5, "arms", "hot", HOT);
      c.path("arms", 3, "none", [c.M(l.a.x, l.a.y + 4), c.Q(l.a.x - 8, l.a.y + 16, l.a.x - 4, l.a.y + 28)], HOT);
      c.path("arms", 3, "none", [c.M(l.c.x, l.c.y), c.Q(l.c.x + 8, l.c.y + 14, l.c.x + 3, l.c.y + 24)], HOT);
      return;
    }
    case "resin-drip": {
      // resin drips from the left elbow to a pool on the floor (the drops fall, the plate moves them)
      const floor = 300;
      const e = c.arm(-1).b;
      const x = hold(e, 16).x;
      c.line(x, e.y + 4, x, e.y + 40, 2.4, "arms", HOT);
      for (let i = 0; i < 4; i++) c.ring(x + (i % 2 === 0 ? -1.8 : 1.8), e.y + 6, 2.2, "arms", "hot", { ...HOT, fx: `drop:${i}`, prm: [Math.max(0, floor - (e.y + 6))] });
      c.oval(x, floor + 3, 14, 2.6, 0, "legs", "tint", HOT);
      return;
    }
    case "trailing-bandage": {
      // a loose end from the left knee runs across the floor under the right foot
      const L = c.leg(-1);
      const R = c.leg(1);
      const p0 = L.b;
      const p1 = { x: L.c.x - 10, y: Math.min(296, L.c.y + 6) };
      const p2 = { x: R.c.x + 4, y: Math.min(300, R.c.y + 7) };
      c.path("legs", 3.6, "none", [c.M(p0.x, p0.y), c.Q(p0.x - 16, p1.y - 14, p1.x, p1.y), c.Q((p1.x + p2.x) / 2, p1.y + 16, p2.x, p2.y)], HOT);
      for (let k = 0; k < 3; k++) c.line(p2.x - 8 + k * 5, p2.y - 5, p2.x - 4 + k * 5, p2.y + 3, 1.6, "legs", VOID);
      return;
    }
    case "toe-tag": {
      const a = c.leg(1).c;
      const tag = hold({ x: a.x + 40, y: a.y - 10 }, 18);
      c.line(a.x + 13, a.y + 4, tag.x - 12, tag.y, 1.6, "legs", HOT);
      poly(c, "legs", 1.6, "dark", box(tag.x - 12, tag.y - 8, tag.x + 12, tag.y + 8), true, HOT);
      c.ring(tag.x - 8, tag.y, 1.5, "legs", "plate");
      c.line(tag.x - 3, tag.y - 3, tag.x + 9, tag.y - 3, 1.3, "legs", HOT);
      c.line(tag.x - 3, tag.y + 2, tag.x + 7, tag.y + 2, 1.3, "legs", HOT);
      return;
    }
    // ---- the werewolf
    case "shaved-abs": {
      // a bare patch the shape of a six-pack in the fur
      const x = cx;
      const y = neck.y + 66;
      poly(c, "ribs", 1.2, "dark", box(x - 17, y - 24, x + 17, y + 24), true, VOID);
      for (let row = 0; row < 3; row++) {
        for (const x0 of [x - 13, x + 1]) poly(c, "ribs", 1.5, "none", box(x0, y - 22 + row * 15, x0 + 12, y - 10 + row * 15), true, HOT);
      }
      return;
    }
    case "flea-collar": {
      const x = neck.x;
      const y = neck.y - 3;
      c.oval(x, y, 21, 6.5, 0, "spine", "none", HOT);
      for (const dx of [-14, -7, 0, 7, 14]) c.ring(x + dx, y + 6.5 * Math.sqrt(1 - (dx / 21) ** 2), 1.4, "spine", "hot", HOT);
      c.ring(x, y + 12, 3.8, "spine", "plate", HOT);
      c.oval(x + 27, y - 9, 2.6, 1.8, 0, "spine", "hot", HOT);
      for (const k of [-1, 0, 1]) c.line(x + 27 + k * 2, y - 8, x + 27 + k * 4, y - 3, 1, "spine", HOT);
      return;
    }
    case "stuck-razor": {
      const l = c.leg(-1);
      const m = hold(along(l.a, l.b, 0.5), 28);
      const a0 = { x: m.x - 14, y: m.y + 22 };
      const a1 = { x: m.x + 10, y: m.y - 14 };
      c.line(a0.x, a0.y, a1.x, a1.y, 4.4, "legs", HOT);
      const d = unit(a0, a1);
      const n = { x: -d.y, y: d.x };
      poly(c, "legs", 1.6, "tint", [{ x: a1.x + n.x * 9, y: a1.y + n.y * 9 }, { x: a1.x - n.x * 9, y: a1.y - n.y * 9 }, { x: a1.x - n.x * 9 + d.x * 8, y: a1.y - n.y * 9 + d.y * 8 }, { x: a1.x + n.x * 9 + d.x * 8, y: a1.y + n.y * 9 + d.y * 8 }], true, HOT);
      for (const [dx, dy] of [[-12, -4], [14, 8], [-6, -10], [16, -6]] as const) c.line(m.x + dx, m.y + dy, m.x + dx + 3, m.y + dy + 2, 1.2, "legs", HOT);
      return;
    }
    case "moon-watch": {
      const w = hold(c.arm(-1).c, 34);
      c.ring(w.x, w.y, 10.5, "arms", "dark", HOT);
      c.ring(w.x, w.y, 6.2, "arms", "none", HOT);
      c.ring(w.x - 2.6, w.y, 3.6, "arms", "hot", HOT);
      c.line(w.x, w.y - 10.5, w.x, w.y - 17, 4, "arms", HOT);
      c.line(w.x, w.y + 10.5, w.x, w.y + 17, 4, "arms", HOT);
      // it keeps looking at the moon: a crescent a little way off, toward the middle of the plate
      const dir = w.x < 120 ? 1 : -1;
      c.line(w.x + dir * 12, w.y, w.x + dir * 28, w.y, 1.4, "arms", HOT);
      c.ring(w.x + dir * 38, w.y, 9, "arms", "hot", HOT);
      c.ring(w.x + dir * 34.5, w.y - 1, 7.5, "arms", "dark");
      return;
    }
    case "chewed-slipper": {
      const q = c.headView === "side" ? z(20, -17) : z(0, -12);
      c.oval(q.x, q.y, 19, 6, 0, "jaw", "dark", HOT);
      c.oval(q.x + 11, q.y - 1, 8, 5, 0, "jaw", "tint", HOT);
      c.ring(q.x - 8, q.y - 5.5, 2, "jaw", "plate");
      c.ring(q.x + 3, q.y + 5.5, 2, "jaw", "plate");
      for (let i = 0; i < 3; i++) c.ring(q.x - 12, q.y + 11 + i * 5, 1.4, "jaw", "hot", HOT);
      return;
    }
    case "tucked-tail": {
      const B = { x: cx, y: pelvis.y + 18 };
      const C = { x: cx + 6, y: pelvis.y + 56 };
      const E = { x: cx + 20, y: pelvis.y + 72 };
      c.path("pelvis", 4, "none", [c.M(B.x, B.y), c.Q(C.x - 8, C.y, C.x, C.y), c.Q(C.x + 8, C.y + 10, E.x, E.y)], HOT);
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        const p = t < 0.6 ? along(B, C, t / 0.6) : along(C, E, (t - 0.6) / 0.4);
        c.oval(p.x, p.y, 3.2, 2.4, 0, "pelvis", "dark", HOT);
      }
      c.line(E.x, E.y, E.x + 8, E.y - 4, 2.4, "pelvis", HOT);
      return;
    }
    case "lint-roller": {
      const w = hold(c.arm(-1).c, 30);
      c.line(w.x, w.y, w.x, w.y + 24, 3, "arms", HOT);
      poly(c, "arms", 1.6, "tint", box(w.x - 14, w.y + 24, w.x + 14, w.y + 38), true, HOT);
      for (let k = 0; k < 3; k++) c.line(w.x - 10 + k * 7, w.y + 26, w.x - 8 + k * 7, w.y + 36, 1.1, "arms", VOID);
      for (let k = 0; k < 3; k++) c.line(w.x - 8 + k * 8, w.y + 24, w.x - 10 + k * 8, w.y + 19, 1.1, "arms", HOT);
      return;
    }
    case "rosette": {
      const x = cx + 20;
      const y = neck.y + 50;
      c.ring(x, y, 11, "ribs", "dark", HOT);
      c.ring(x, y, 6.5, "ribs", "none", HOT);
      c.ring(x, y, 2.4, "ribs", "hot", HOT);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        c.line(x + Math.cos(a) * 6.5, y + Math.sin(a) * 6.5, x + Math.cos(a) * 11, y + Math.sin(a) * 11, 1.2, "ribs", HOT);
      }
      c.line(x - 5, y + 10, x - 9, y + 28, 4, "ribs", HOT);
      c.line(x + 5, y + 10, x + 9, y + 28, 4, "ribs", HOT);
      return;
    }
    // ---- the monster
    case "stapled-receipt": {
      const s = hold(c.arm(1).a, 26);
      const x = s.x;
      const y0 = s.y - 4;
      const y1 = s.y + 40;
      poly(c, "arms", 1.5, "dark", [{ x: x - 8, y: y0 }, { x: x + 8, y: y0 }, { x: x + 8, y: y1 }, { x: x + 5.3, y: y1 + 4 }, { x: x + 2.7, y: y1 }, { x, y: y1 + 4 }, { x: x - 2.7, y: y1 }, { x: x - 5.3, y: y1 + 4 }, { x: x - 8, y: y1 }], true, HOT);
      for (const o of [6, 12, 18, 24, 30]) c.line(x - 5, y0 + o, x + 5 - (o === 30 ? 4 : 0), y0 + o, 1.2, "arms", HOT);
      c.line(x - 3, y0 + 2, x + 3, y0 + 2, 2.2, "arms", HOT);
      return;
    }
    case "chest-zip": {
      const x = cx;
      const y0 = neck.y + 10;
      const y1 = neck.y + 86;
      c.line(x, y0, x, y1, 1.4, "ribs", VOID);
      let left = true;
      for (let y = y0 + 4; y < y1 - 2; y += 5) {
        c.line(x + (left ? -5 : 1), y, x + (left ? -1 : 5), y, 1.8, "ribs", HOT);
        left = !left;
      }
      c.ring(x, y0 - 3, 3.4, "ribs", "dark", HOT);
      poly(c, "ribs", 1.5, "dark", box(x - 3, y0, x + 3, y0 + 9), true, HOT);
      return;
    }
    case "backwards-hand": {
      // a bigger hand at the left wrist, fingers pointing back up the arm
      const l = c.arm(-1);
      const k = 4.6;
      let d = unit(l.c, l.b);
      const reach = 7 + 11 * k + 4;
      const tip = { x: l.c.x + d.x * reach, y: l.c.y + d.y * reach };
      if (tip.x < 5 || tip.x > 235) d = { x: -d.x, y: d.y };
      if (tip.y < 5 || tip.y > 315) d = { x: d.x, y: -d.y };
      const keep = (p: P, room: number): P => ({ x: Math.min(240 - room, Math.max(room, p.x)), y: Math.min(320 - room, Math.max(room, p.y)) });
      const palm = keep({ x: l.c.x + d.x * 7, y: l.c.y + d.y * 7 }, 8);
      c.ring(palm.x, palm.y, 7, "arms", "tint", HOT);
      DIGITS.forEach(([sp, a, b]) => {
        const d1 = turn(d, sp, 1);
        const d2 = turn(d, sp + 0.2, 1);
        const f1 = keep({ x: palm.x + d1.x * a * k, y: palm.y + d1.y * a * k }, 4);
        const f2 = keep({ x: f1.x + d2.x * b * k, y: f1.y + d2.y * b * k }, 4);
        c.line(palm.x, palm.y, f1.x, f1.y, 2.6, "arms", HOT);
        c.line(f1.x, f1.y, f2.x, f2.y, 2.4, "arms", HOT);
        c.ring(f1.x, f1.y, 1.8, "arms", "hot", HOT);
      });
      const n = { x: -d.y, y: d.x };
      for (let i = -2; i <= 2; i++) c.line(l.c.x + n.x * i * 2.6, l.c.y + n.y * i * 2.6, l.c.x + n.x * i * 2.6 + d.x * 4, l.c.y + n.y * i * 2.6 + d.y * 4, 1.4, "arms", VOID);
      return;
    }
    case "loose-thread": {
      const e = c.arm(-1).b;
      const x = hold(e, 16).x;
      const y0 = e.y + 3;
      c.path("arms", 1.8, "none", [c.M(x, y0), c.Q(x - 12, y0 + 34, x + 3, y0 + 62), c.Q(x + 16, y0 + 88, x - 6, y0 + 112)], HOT);
      c.ring(x - 6, y0 + 112, 2.6, "arms", "hot", HOT);
      for (let i = 0; i < 3; i++) c.line(x - 6, y0 - 4 + i * 3, x + 6, y0 - 4 + i * 3, 1.2, "arms", HOT);
      return;
    }
    case "property-labels": {
      const tagAt = (p: P, part: Part): void => {
        const q = hold(p, 16);
        poly(c, part, 1.5, "dark", box(q.x - 9, q.y - 6, q.x + 9, q.y + 6), true, HOT);
        c.line(q.x - 5, q.y - 2, q.x + 5, q.y - 2, 1.2, part, HOT);
        c.line(q.x - 5, q.y + 2, q.x + 2, q.y + 2, 1.2, part, HOT);
        c.line(q.x - 9, q.y - 6, q.x - 14, q.y - 12, 1.2, part, HOT);
      };
      tagAt(along(c.leg(1).a, c.leg(1).b, 0.5), "legs");
      tagAt(along(c.leg(-1).b, c.leg(-1).c, 0.5), "legs");
      tagAt(along(c.arm(-1).a, c.arm(-1).b, 0.5), "arms");
      return;
    }
    case "ear-jar": {
      poly(c, "skull", 1.6, "dark", [z(21, -58), z(47, -58), z(47, -18), z(21, -18)], true, HOT);
      poly(c, "skull", 1.6, "hot", [z(19, -62), z(49, -62), z(49, -58), z(19, -58)], true, HOT);
      const m = (dx: number, dy: number) => c.M(z(dx, dy).x, z(dx, dy).y);
      const q = (cx1: number, cy1: number, dx: number, dy: number) => c.Q(z(cx1, cy1).x, z(cx1, cy1).y, z(dx, dy).x, z(dx, dy).y);
      c.path("skull", 2, "none", [m(30, -34), q(26, -50, 36, -52), q(44, -52, 42, -38), q(40, -28, 34, -26)], HOT);
      const a = z(21, -30);
      const b = z(47, -30);
      c.line(a.x, a.y, b.x, b.y, 1.2, "skull", VOID);
      return;
    }
    case "big-foot": {
      const a = c.leg(-1).c;
      const dir = c.side ? 1 : -1;
      const ax = clamp(a.x, 46, 194);
      const y = Math.min(300, a.y);
      poly(c, "legs", 1.8, "tint", [{ x: ax - dir * 10, y: y - 6 }, { x: ax + dir * 14, y: y - 8 }, { x: ax + dir * 38, y: y + 2 }, { x: ax + dir * 40, y: y + 9 }, { x: ax - dir * 10, y: y + 9 }], true, HOT);
      for (let k = 0; k < 4; k++) c.line(ax + dir * (24 + k * 4), y + 1, ax + dir * (26 + k * 4), y + 9, 1.2, "legs", VOID);
      return;
    }
    case "jumper-cables": {
      const y = neck.y - 2;
      for (const s of [1, -1]) {
        const x = neck.x + s * 14;
        poly(c, "spine", 1.5, "dark", [{ x: x + s * 2, y: y - 5 }, { x: x + s * 12, y: y - 3 }, { x: x + s * 12, y: y + 3 }, { x: x + s * 2, y: y + 5 }], true, HOT);
        c.path("spine", 2.8, "none", [c.M(x + s * 12, y), c.Q(x + s * 52, y + 12, x + s * 50, y + 62)], HOT);
        c.line(x + s * 4, y - 3, x + s * 4, y + 3, 1.2, "spine", VOID);
        c.line(x + s * 8, y - 3, x + s * 8, y + 3, 1.2, "spine", VOID);
      }
      return;
    }
    default:
      return;
  }
}
