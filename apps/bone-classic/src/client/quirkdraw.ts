/**
 * The drawings of the contestants (requirements 19): quirks, sad props, the acts of three poses and the number card.
 * Pure: every function draws through the helpers of a `QCtx` that `buildSkeleton` hands over, so the shapes follow every
 * stance, mood and gesture, and the builder tags each of them with the quirk it belongs to.
 * The quirks must be the most noticeable things on the plate after the skeleton (requirements 19.30): each is at least 30 units
 * across (34 for the four that cover a body part) in the bright bone tone, with one warm gold for metal (the gold tooth, the medal,
 * the pacemaker) that glints. There are no captions. On an X-ray metal and wood show bright and gaps show dark.
 */
import type { Extra, Fill, Part, Seg, View } from "./skeleton.ts";

export interface P {
  x: number;
  y: number;
}
export interface Limb {
  a: P;
  b: P;
  c: P;
}

export interface QCtx {
  cx: number;
  side: boolean;
  headView: View;
  neck: P;
  pelvis: P;
  /** The ribcage's puff (1 to 1.28). */
  puff: number;
  /** The shoulder, elbow and wrist of an arm: a, b, c. Screen right is s = 1. */
  arm(s: 1 | -1): Limb;
  /** The hip, knee and ankle of a leg: a, b, c. */
  leg(s: 1 | -1): Limb;
  /** A point in the skull's own frame (it tilts with the chin). */
  at(dx: number, dy: number): P;
  line(x1: number, y1: number, x2: number, y2: number, w: number, part: Part, ex?: Extra): void;
  ring(cx: number, cy: number, r: number, part: Part, fill?: Fill, ex?: Extra): void;
  oval(cx: number, cy: number, rx: number, ry: number, rot: number, part: Part, fill: Fill, ex?: Extra): void;
  path(part: Part, w: number, fill: "none" | Fill, segs: Seg[], ex?: Extra): void;
  text(x: number, y: number, size: number, text: string, part: Part, anchor?: "start" | "middle" | "end", ex?: Extra): void;
  M(x: number, y: number): Seg;
  L(x: number, y: number): Seg;
  Q(cx: number, cy: number, x: number, y: number): Seg;
  Z: Seg;
}

export const along = (a: P, b: P, t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export function unit(a: P, b: P): P {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
}
/** A direction turned by `sp` radians the way the finger bones of the builder are (`s` is the side of the body). */
export const turn = (d: P, sp: number, s: number): P => ({ x: d.x * Math.cos(sp) + s * d.y * Math.sin(sp), y: d.y * Math.cos(sp) - s * d.x * Math.sin(sp) });
export const HOT = { tone: "hot" } as const;
export const VOID = { tone: "void" } as const;
export const GOLD = { tone: "gold" } as const;
export const TINT = { tone: "tint" } as const;

/** A closed or open path through points. */
export function poly(c: QCtx, part: Part, w: number, fill: "none" | Fill, pts: P[], closed: boolean, ex?: Extra): void {
  const segs: Seg[] = pts.map((p, i) => (i === 0 ? c.M(p.x, p.y) : c.L(p.x, p.y)));
  if (closed) segs.push(c.Z);
  c.path(part, w, fill, segs, ex);
}
export const box = (x1: number, y1: number, x2: number, y2: number): P[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];

/** A small star of light on metal. The plate makes it glint once every few seconds (`fx: "glint"`). */
export function sparkle(c: QCtx, x: number, y: number, r: number, part: Part): void {
  const ex = { tone: "gold", fx: "glint" } as const;
  c.line(x - r, y, x + r, y, 1.6, part, ex);
  c.line(x, y - r, x, y + r, 1.6, part, ex);
  c.line(x - r * 0.55, y - r * 0.55, x + r * 0.55, y + r * 0.55, 1.2, part, ex);
  c.line(x - r * 0.55, y + r * 0.55, x + r * 0.55, y - r * 0.55, 1.2, part, ex);
}

/** Digit finger bones as the builder draws them: spread, first length, second length. */
export const DIGITS = [[-0.17, 6, 5], [0.16, 5.6, 4.6], [-0.5, 5, 4], [0.95, 4, 3]] as const;

/** Draw one quirk. An unknown id draws nothing. */
export function drawQuirk(id: string, c: QCtx): void {
  const { neck, pelvis, cx } = c;
  const z = c.at;
  switch (id) {
    case "extra-rib": {
      // one rib too many: a bright rogue rib bowing out of the ribcage, wider than all the others
      const y = neck.y;
      c.path("ribs", 3.8, "none", [c.M(cx - 3, y + 44), c.Q(cx - 48, y + 36, cx - 42, y + 58), c.Q(cx - 40, y + 72, cx - 12, y + 78)], HOT);
      c.path("ribs", 1.2, "none", [c.M(cx - 6, y + 47), c.Q(cx - 38, y + 41, cx - 35, y + 58)], VOID);
      return;
    }
    case "pacemaker": {
      const bx = cx - 24;
      const by = neck.y + 32;
      poly(c, "ribs", 1.6, "gold", box(bx - 10, by - 6.5, bx + 10, by + 6.5), true, GOLD);
      c.line(bx - 6, by - 1, bx + 3, by - 1, 1.4, "ribs", VOID);
      c.ring(bx + 5.5, by + 2.5, 1.8, "ribs", "dark");
      c.path("ribs", 1.8, "none", [c.M(bx + 10, by), c.Q(cx - 6, by + 4, cx, neck.y + 46), c.Q(cx + 5, neck.y + 58, cx - 3, neck.y + 70)], GOLD);
      c.ring(cx - 3, neck.y + 70, 2.6, "ribs", "gold", GOLD);
      sparkle(c, bx + 9, by - 8, 12, "ribs");
      return;
    }
    case "spoon": {
      c.line(cx - 12, neck.y + 51, cx + 18, neck.y + 84, 3.8, "ribs", HOT);
      c.oval(cx - 15, neck.y + 40, 7.5, 10.5, -20, "ribs", "hot", HOT);
      c.oval(cx - 15, neck.y + 40, 4, 7, -20, "ribs", "dark");
      return;
    }
    case "medal": {
      const x = cx + 18;
      const y = neck.y + 56;
      c.line(x - 5, y - 8, x - 9, y - 28, 4.2, "ribs", HOT);
      c.line(x + 5, y - 8, x + 1, y - 28, 4.2, "ribs", HOT);
      c.ring(x, y, 9, "ribs", "gold", GOLD);
      c.ring(x, y, 5.4, "ribs", "dark");
      c.ring(x, y, 2.4, "ribs", "gold", GOLD);
      sparkle(c, x + 9, y - 9, 12, "ribs");
      return;
    }
    case "birds-nest": {
      const y = neck.y + 66;
      c.path("ribs", 2.2, "none", [c.M(cx - 22, y), c.Q(cx - 10, y + 16, cx + 2, y + 8), c.Q(cx + 14, y + 2, cx + 22, y + 10), c.M(cx - 20, y + 6), c.Q(cx, y + 20, cx + 20, y + 4), c.M(cx - 18, y + 12), c.Q(cx + 2, y + 22, cx + 18, y + 14)], HOT);
      c.line(cx - 22, y, cx - 31, y - 7, 2, "ribs", HOT);
      c.line(cx + 22, y + 10, cx + 31, y + 4, 2, "ribs", HOT);
      c.ring(cx - 8, y + 5, 4.2, "ribs", "hot", HOT);
      c.ring(cx + 1, y + 7, 4.2, "ribs", "hot", HOT);
      c.ring(cx + 12, y - 6, 5.4, "ribs", "hot", HOT);
      c.ring(cx + 13.5, y - 7.5, 1.1, "ribs", "dark");
      poly(c, "ribs", 1.4, "hot", [{ x: cx + 17, y: y - 8 }, { x: cx + 25, y: y - 5 }, { x: cx + 17, y: y - 3 }], true, HOT);
      return;
    }
    case "bow-tie": {
      const y = neck.y + 8;
      poly(c, "spine", 1.8, "hot", [{ x: cx - 3, y }, { x: cx - 24, y: y - 11 }, { x: cx - 24, y: y + 11 }], true, HOT);
      poly(c, "spine", 1.8, "hot", [{ x: cx + 3, y }, { x: cx + 24, y: y - 11 }, { x: cx + 24, y: y + 11 }], true, HOT);
      c.ring(cx, y, 4.4, "spine", "dark", HOT);
      return;
    }
    case "taped-skull": {
      poly(c, "skull", 2, "none", [z(-19, -46), z(-12, -53), z(-6, -45), z(0, -54), z(6, -46), z(13, -53), z(19, -47)], false, VOID);
      const a = z(-17, -59);
      const b = z(11, -37);
      const d = z(-4, -63);
      const e = z(19, -44);
      c.line(a.x, a.y, b.x, b.y, 6.4, "skull", HOT);
      c.line(d.x, d.y, e.x, e.y, 6.4, "skull", HOT);
      return;
    }
    case "gold-tooth": {
      const side = c.headView === "side";
      const [x1, x2, y1, y2] = side ? [10.5, 15, -26, -19] : [1, 5.8, -26, -18];
      poly(c, "skull", 1.4, "gold", [z(x1!, y1!), z(x2!, y1!), z(x2!, y2!), z(x1!, y2!)], true, GOLD);
      const g = side ? z(12.8, -22.5) : z(3.4, -22);
      sparkle(c, g.x, g.y, 19, "skull");
      return;
    }
    case "tiny-wig": {
      // a cap too small for the skull, perched to one side, with curls and a long lock that hangs down
      const top = z(5, -73);
      c.path("skull", 1.8, "hot", [c.M(z(-6, -52).x, z(-6, -52).y), c.Q(top.x, top.y, z(17, -53).x, z(17, -53).y), c.L(z(15, -49).x, z(15, -49).y), c.L(z(12, -53).x, z(12, -53).y), c.L(z(9, -49).x, z(9, -49).y), c.L(z(6, -53).x, z(6, -53).y), c.L(z(3, -49).x, z(3, -49).y), c.L(z(0, -53).x, z(0, -53).y), c.L(z(-3, -49).x, z(-3, -49).y), c.Z], HOT);
      for (const [dx, dy] of [[-1, -62], [6, -68], [13, -61]] as const) c.ring(z(dx, dy).x, z(dx, dy).y, 3.4, "skull", "hot", HOT);
      const l0 = z(16, -52);
      const l1 = z(26, -42);
      const l2 = z(20, -24);
      c.path("skull", 3.4, "none", [c.M(l0.x, l0.y), c.Q(l1.x, l1.y, l2.x, l2.y)], HOT);
      return;
    }
    case "monocle": {
      const eye = c.headView === "side" ? z(6.5, -41) : z(-7, -40);
      c.ring(eye.x, eye.y, 10, "skull", "none", HOT);
      const end = c.headView === "side" ? z(0, -4) : z(-13, -4);
      c.path("skull", 1.8, "none", [c.M(eye.x - 2, eye.y + 10), c.Q(eye.x - 14, eye.y + 22, end.x, end.y)], HOT);
      return;
    }
    case "missing-finger": {
      // a bigger left hand with a finger bone missing: a dotted gap where it should be
      const l = c.arm(-1);
      const k = 3.8;
      // The hand follows the forearm. Where the forearm points off the plate (a shrug, a raised arm at the edge) the hand turns
      // back toward the plate instead, so that the whole hand stays inside it and keeps its size.
      let d = unit(l.b, l.c);
      const reach = 7 + 11 * k + 4; // palm, longest finger, and a little more
      const tip = { x: l.c.x + d.x * reach, y: l.c.y + d.y * reach };
      if (tip.x < 5 || tip.x > 235) d = { x: -d.x, y: d.y };
      if (tip.y < 5 || tip.y > 315) d = { x: d.x, y: -d.y };
      // every point of the hand is kept inside the plate, with room for the radius of what is drawn at it
      const keep = (p: P, room: number): P => ({ x: Math.min(240 - room, Math.max(room, p.x)), y: Math.min(320 - room, Math.max(room, p.y)) });
      const palm = keep({ x: l.c.x + d.x * 7, y: l.c.y + d.y * 7 }, 8);
      c.ring(palm.x, palm.y, 7, "arms", "tint", HOT);
      DIGITS.forEach(([sp, a, b], n) => {
        const d1 = turn(d, sp, -1);
        const d2 = turn(d, sp + 0.2, -1);
        const f1 = keep({ x: palm.x + d1.x * a * k, y: palm.y + d1.y * a * k }, 4);
        const f2 = keep({ x: f1.x + d2.x * b * k, y: f1.y + d2.y * b * k }, 4);
        if (n === 1) {
          for (const t of [0.25, 0.5, 0.75, 1]) {
            const p = along(palm, f2, t);
            c.ring(p.x, p.y, 1.3, "arms", "hot", HOT);
          }
          return;
        }
        c.line(palm.x, palm.y, f1.x, f1.y, 2.6, "arms", HOT);
        c.line(f1.x, f1.y, f2.x, f2.y, 2.4, "arms", HOT);
        c.ring(f1.x, f1.y, 1.8, "arms", "hot", HOT);
      });
      return;
    }
    case "uneven-arms": {
      // bright measuring brackets along both arms: one is plainly longer
      for (const s of [1, -1] as const) {
        const l = c.arm(s);
        const u = unit(l.a, l.c);
        let n = { x: -u.y, y: u.x };
        if (n.x * s < 0) n = { x: -n.x, y: -n.y };
        const p1 = { x: l.a.x + n.x * 10, y: l.a.y + n.y * 10 };
        const p2 = { x: l.c.x + n.x * 10, y: l.c.y + n.y * 10 };
        c.line(p1.x, p1.y, p2.x, p2.y, 2.2, "arms", HOT);
        for (const p of [p1, p2]) c.line(p.x - n.x * 4.5, p.y - n.y * 4.5, p.x + n.x * 4.5, p.y + n.y * 4.5, 2, "arms", HOT);
      }
      return;
    }
    case "dog-femur": {
      // a short, chewed dog bone where the thigh bone should be, and a dark gap below it
      const l = c.leg(-1);
      const u = unit(l.a, l.b);
      const n = { x: -u.y, y: u.x };
      const cut = along(l.a, l.b, 0.48);
      const rest = along(l.a, l.b, 0.9);
      c.line(cut.x, cut.y, rest.x, rest.y, 10, "legs", VOID);
      c.line(l.a.x, l.a.y, cut.x, cut.y, 6.4, "legs", HOT);
      for (const p of [l.a, cut]) {
        c.ring(p.x + n.x * 3.8, p.y + n.y * 3.8, 4.4, "legs", "hot", HOT);
        c.ring(p.x - n.x * 3.8, p.y - n.y * 3.8, 4.4, "legs", "hot", HOT);
      }
      for (const [o, t] of [[3.8, 1.2], [-3.8, 0.4], [0, 3.6]] as const) c.ring(cut.x + n.x * o + u.x * t * 2, cut.y + n.y * o + u.y * t * 2, 1.5, "legs", "dark");
      c.line(rest.x, rest.y, rest.x + u.x * 4, rest.y + u.y * 4, 5, "legs", HOT);
      return;
    }
    case "peg-leg": {
      const l = c.leg(1);
      const u = unit(l.b, l.c);
      const n = { x: -u.y, y: u.x };
      const top = along(l.b, l.c, 0.08);
      const mid = along(l.b, l.c, 0.6);
      c.line(top.x, top.y, l.c.x, l.c.y, 10, "legs", VOID);
      c.line(l.c.x, l.c.y + 2, l.c.x + 14, l.c.y + 6, 7, "legs", VOID);
      c.line(top.x, top.y, mid.x, mid.y, 6.4, "legs", HOT);
      c.line(mid.x, mid.y, l.c.x, l.c.y, 4, "legs", HOT);
      for (const t of [0.12, 0.2]) {
        const p = along(l.b, l.c, t);
        c.line(p.x - n.x * 6, p.y - n.y * 6, p.x + n.x * 6, p.y + n.y * 6, 2.2, "legs", HOT);
      }
      c.line(l.c.x - n.x * 3.4, l.c.y - n.y * 3.4, l.c.x + n.x * 3.4, l.c.y + n.y * 3.4, 2.6, "legs", HOT);
      return;
    }
    case "tan-line": {
      // two dark bands across each thigh, edged in bright lines: where shorts and socks used to be
      for (const s of [1, -1] as const) {
        const l = c.leg(s);
        const u = unit(l.a, l.b);
        const n = { x: -u.y, y: u.x };
        for (const t of [0.22, 0.78]) {
          const p = along(l.a, l.b, t);
          c.line(p.x - n.x * 12, p.y - n.y * 12, p.x + n.x * 12, p.y + n.y * 12, 4.6, "legs", VOID);
          for (const o of [-3.4, 3.4]) c.line(p.x + u.x * o - n.x * 10, p.y + u.y * o - n.y * 10, p.x + u.x * o + n.x * 10, p.y + u.y * o + n.y * 10, 1.4, "legs", HOT);
        }
      }
      return;
    }
    case "baggy-trunks": {
      // slack trunks, a slanted waistband, one side already sliding down
      const hw = 36;
      const y = pelvis.y;
      c.path("pelvis", 2.4, "tint", [c.M(cx - hw, y + 2), c.L(cx + hw, y + 12), c.Q(cx + hw + 8, y + 36, cx + hw - 10, y + 50), c.L(cx + 5, y + 36), c.L(cx - 5, y + 36), c.L(cx - hw + 10, y + 44), c.Q(cx - hw - 7, y + 28, cx - hw, y + 2), c.Z], HOT);
      c.line(cx - hw, y + 2, cx + hw, y + 12, 3.2, "pelvis", HOT);
      c.line(cx - 12, y + 18, cx - 8, y + 34, 1.4, "pelvis", HOT);
      c.line(cx + 14, y + 22, cx + 20, y + 40, 1.4, "pelvis", HOT);
      return;
    }
    default:
      return;
  }
}

/** The sad props (requirements 19.10). The moving parts carry `fx` and `prm`; the plate moves them. */
export function drawProp(id: string, c: QCtx): void {
  const floor = 302;
  const drops = (x: number, y: number, part: Part): void => {
    for (let i = 0; i < 4; i++) c.ring(x + (i % 2 === 0 ? -1.8 : 1.8), y, 2.2, part, "hot", { ...HOT, fx: `drop:${i}`, prm: [Math.max(0, floor - y)] });
  };
  switch (id) {
    case "shaker": {
      const p = c.at;
      poly(c, "skull", 1.6, "tint", [p(9, -17), p(21, -17), p(20, 2), p(10, 2)], true, HOT);
      poly(c, "skull", 1.6, "hot", [p(10, -22), p(20, -22), p(20, -17), p(10, -17)], true, HOT);
      drops(c.cx, p(0, -6).y, "ribs");
      c.oval(c.cx, floor + 3, 16, 2.6, 0, "legs", "tint", HOT);
      return;
    }
    case "towel": {
      const hw = (12 + 20 * Math.sin((Math.PI * 7.4) / 11.6)) * c.puff;
      const x = c.cx + hw;
      const y = c.neck.y + 58;
      const sway = { tone: "hot", fx: "sway", prm: [x + 7, y] } as const;
      c.line(x - 3, y - 1, x + 17, y - 1, 2.2, "ribs", HOT);
      poly(c, "ribs", 1.6, "tint", [{ x, y }, { x: x + 14, y }, { x: x + 14, y: y + 36 }, { x, y: y + 36 }], true, sway);
      for (const o of [10, 17, 24]) c.line(x, y + o, x + 14, y + o, 1.4, "ribs", sway);
      return;
    }
    case "oil": {
      const l = c.arm(-1);
      const u = unit(l.a, l.b);
      const n = { x: -u.y, y: u.x };
      for (const t of [0.3, 0.5, 0.7]) {
        const p = along(l.a, l.b, t);
        c.line(p.x + n.x * 3 - u.x * 2, p.y + n.y * 3 - u.y * 2, p.x + n.x * 3 + u.x * 2, p.y + n.y * 3 + u.y * 2, 1.4, "arms", HOT);
      }
      drops(l.b.x, l.b.y + 4, "arms");
      c.oval(l.b.x, floor + 3, 10, 2.2, 0, "legs", "tint", HOT);
      return;
    }
    default:
      return;
  }
}

/** What the skeleton gets wrong in three poses (requirements 19.9). The popped rib is the builder's (`fx: "pop"`). */
export function drawAct(poseId: string, c: QCtx): void {
  if (poseId === "abs-and-thighs") {
    for (let i = 0; i < 4; i++) c.line(c.cx - 9, c.neck.y + 56 + i * 8, c.cx + 9, c.neck.y + 56 + i * 8, 1.8, "spine", HOT);
    c.path("spine", 1.4, "none", [c.M(c.cx - 12, c.neck.y + 53), c.L(c.cx - 14, c.neck.y + 53), c.L(c.cx - 14, c.neck.y + 83), c.L(c.cx - 12, c.neck.y + 83)], HOT);
  } else if (poseId === "front-double-biceps") {
    const l = c.arm(1);
    const mid = along(l.a, l.b, 0.5);
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const p = along(l.a, l.b, t);
      c.ring(p.x, p.y - Math.sin(Math.PI * t) * 9 - 3, 1, "arms", "hot", HOT);
    }
    c.line(mid.x, mid.y - 26, mid.x, mid.y - 15, 1.6, "arms", HOT);
    c.line(mid.x, mid.y - 15, mid.x - 2.6, mid.y - 18.5, 1.6, "arms", HOT);
    c.line(mid.x, mid.y - 15, mid.x + 2.6, mid.y - 18.5, 1.6, "arms", HOT);
  }
}

/** The number card: pinned to the pelvis or held in the right hand. Digits only, big: the number is what people shout. */
export function drawCard(number: number, style: "pinned" | "held", c: QCtx): void {
  const digits = String(Math.min(99, Math.max(0, Math.floor(Number.isFinite(number) ? number : 0))));
  let x: number;
  let y: number;
  let part: Part;
  if (style === "held") {
    const w = c.arm(1).c;
    x = Math.min(220, Math.max(20, w.x + 12));
    y = Math.min(296, Math.max(30, w.y + 18));
    part = "arms";
    c.line(w.x, w.y, x, y, 1.8, part, HOT);
  } else {
    x = c.cx - (c.side ? 34 : 48);
    y = c.pelvis.y + 14;
    part = "pelvis";
  }
  // 36.4 by 24.4: a hair over 36 by 24, so rounding to a tenth never takes it under
  poly(c, part, 1.4, "hot", box(x - 18.2, y - 12.2, x + 18.2, y + 12.2), true);
  c.ring(x - 14.5, y - 8.5, 1.1, part, "dark");
  c.ring(x + 14.5, y - 8.5, 1.1, part, "dark");
  c.text(x, y + 6.2, 17, digits, part, "middle", VOID);
}
