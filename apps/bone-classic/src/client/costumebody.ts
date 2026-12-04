/**
 * The costume's body as a chunky cartoon (requirements 24.17): a thick near-black outline round flat fills, a big head with a simple
 * face, drawn under the bones and the kind's overlay. It follows the SAME joints as the bones (the model's shoulders, elbows, wrists,
 * hips, knees and ankles), so it moves with the athlete. Pure: numbers in, SVG text out, colours only as palette tokens (defined in
 * hall.html; a class on the drawing, `k-<kind>`, sets the costume's). Nothing here draws text.
 */
import type { Limb, P } from "./quirkdraw.ts";

/** The head's radius in drawing units: a head of about a quarter of the figure's height. */
export const HEAD_R = 34;
/** How far a limb's drawing reaches from its joint line (half its width plus the outline), for the figure's bounds. */
export const BODY_PAD = 15;

export interface BodyInfo {
  kind: string;
  cx: number;
  neck: P;
  pelvis: P;
  /** The head's centre: above the neck, big. */
  head: P;
  /** Right (s = 1) then left (s = -1). */
  arms: readonly [Limb, Limb];
  legs: readonly [Limb, Limb];
  side: boolean;
  /** The face is seen (a back view has a blank head). */
  front: boolean;
}

const OUT = "var(--outline)";
const FILL = "var(--fig-fill)";
const ALT = "var(--fig-alt)";
const FACE = "var(--fig-face)";
const LINE = "var(--fig-line)";
const HOT = "var(--fig-hot)";
/** The outline is this much wider than what it surrounds (3 px at the size the five are shown, on each side about 1.5). */
const RIM = 7;

const n = (v: number): number => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);
const unit = (a: P, b: P): P => {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const pts = (list: readonly P[]): string => list.map((p) => `${n(p.x)} ${n(p.y)}`).join(" L");

/** The body of the costume, as SVG text (a group). */
export function bodySvg(b: BodyInfo): string {
  // each part is its own sticker, in this order (legs, torso, arms, head): its outline, then its fill. `top` is the details.
  const body: string[] = [];
  const top: string[] = [];
  const { cx, neck, pelvis, head: H } = b;
  const R = HEAD_R;
  const monster = b.kind === "monster";
  const wolf = b.kind === "werewolf";
  const mummy = b.kind === "mummy";
  const skeleton = !monster && !wolf && !mummy;

  const lineOf = (p: P, q: P, w: number, col: string): string => `<line x1="${n(p.x)}" y1="${n(p.y)}" x2="${n(q.x)}" y2="${n(q.y)}" stroke="${col}" stroke-width="${n(w)}" stroke-linecap="round"/>`;
  /** A limb of two bones: both outlines first, then both fills, so that the joint has no ring in it. */
  const chain = (p: P, q: P, r: P, w1: number, w2: number, col: string): void => {
    body.push(lineOf(p, q, w1 + RIM, OUT), lineOf(q, r, w2 + RIM, OUT), lineOf(p, q, w1, col), lineOf(q, r, w2, col));
  };
  const seg = (p: P, q: P, w: number, col: string): void => void body.push(lineOf(p, q, w + RIM, OUT), lineOf(p, q, w, col));
  const disc = (c: P, r: number, col: string): void => void body.push(`<circle cx="${n(c.x)}" cy="${n(c.y)}" r="${n(r + RIM / 2)}" fill="${OUT}"/><circle cx="${n(c.x)}" cy="${n(c.y)}" r="${n(r)}" fill="${col}"/>`);
  const poly = (list: readonly P[], col: string, w = 0): void => {
    const d = `M${pts(list)} Z`;
    body.push(`<path d="${d}" fill="${OUT}" stroke="${OUT}" stroke-width="${n(w + RIM)}" stroke-linejoin="round"/><path d="${d}" fill="${col}" stroke="${col}" stroke-width="${n(w)}" stroke-linejoin="round"/>`);
  };

  // ---- the werewolf's tail: behind everything
  if (wolf) {
    const d = `M${n(cx + 8)} ${n(pelvis.y + 14)} Q${n(cx + 62)} ${n(pelvis.y + 6)} ${n(cx + 62)} ${n(pelvis.y + 56)}`;
    body.push(`<path d="${d}" fill="none" stroke="${OUT}" stroke-width="${16 + RIM}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${FILL}" stroke-width="16" stroke-linecap="round"/>`);
    body.push(lineOf({ x: cx + 62, y: pelvis.y + 44 }, { x: cx + 62, y: pelvis.y + 58 }, 14, HOT));
  }

  // ---- legs and feet
  b.legs.forEach((L, i) => {
    const dir = b.side ? 1 : i === 0 ? 1 : -1;
    const foot = { x: L.c.x + dir * 9, y: L.c.y + 6 };
    body.push(`<ellipse cx="${n(foot.x)}" cy="${n(foot.y)}" rx="${18 + RIM / 2}" ry="${9 + RIM / 2}" fill="${OUT}"/><ellipse cx="${n(foot.x)}" cy="${n(foot.y)}" rx="18" ry="9" fill="${ALT}"/>`);
    chain(L.a, L.b, L.c, 23, 19, FILL);
  });

  // ---- the torso: shoulders to hips, rounded
  const sR = b.arms[0].a;
  const sL = b.arms[1].a;
  const hR = b.legs[0].a;
  const hL = b.legs[1].a;
  const torso: P[] = [
    { x: sL.x - 2, y: sL.y - 4 },
    { x: cx, y: Math.min(sL.y, sR.y) - 12 },
    { x: sR.x + 2, y: sR.y - 4 },
    { x: hR.x + 7, y: hR.y + 2 },
    { x: cx, y: hR.y + 12 },
    { x: hL.x - 7, y: hL.y + 2 },
  ];
  poly(torso, FILL, 14);
  seg({ x: cx, y: neck.y - 6 }, { x: cx, y: neck.y + 16 }, 22, FILL);

  // ---- arms and hands (a monster's arms do not match: the left one is the other colour)
  b.arms.forEach((A, i) => {
    const col = monster && i === 1 ? ALT : FILL;
    chain(A.a, A.b, A.c, 17, 15, col);
    const d = unit(A.b, A.c);
    disc({ x: A.c.x + d.x * 8, y: A.c.y + d.y * 8 }, 10, skeleton || mummy ? FACE : col);
  });

  // ---- the head: big; a stitched suit has a box of a head
  const ears = wolf
    ? [
        [{ x: H.x - 25, y: H.y - 16 }, { x: H.x - 31, y: H.y - 46 }, { x: H.x - 5, y: H.y - 30 }],
        [{ x: H.x + 25, y: H.y - 16 }, { x: H.x + 31, y: H.y - 46 }, { x: H.x + 5, y: H.y - 30 }],
      ]
    : [];
  for (const e of ears) poly(e, FILL, 4);
  if (wolf) {
    // fur standing up round the top of the head: a zig-zag
    const spikes: P[] = [];
    for (let k = 0; k <= 12; k++) {
      const a = Math.PI * (1.05 + (0.9 * k) / 12);
      const r = k % 2 === 0 ? R + 9 : R - 1;
      spikes.push({ x: H.x + Math.cos(a) * r, y: H.y + Math.sin(a) * r });
    }
    poly(spikes, FILL, 2);
  }
  if (monster) {
    const box: P[] = [
      { x: H.x - R, y: H.y - R + 4 },
      { x: H.x + R, y: H.y - R + 4 },
      { x: H.x + R, y: H.y + R - 4 },
      { x: H.x - R, y: H.y + R - 4 },
    ];
    poly(box, FACE, 14);
  } else {
    disc(H, R, wolf ? FILL : FACE);
  }

  // ---- details, on top of the fills
  if (mummy) {
    // wraps: bands across every limb and the torso, lime shadows
    const band = (p: P, q: P, w = 3.6): void => void top.push(`<line x1="${n(p.x)}" y1="${n(p.y)}" x2="${n(q.x)}" y2="${n(q.y)}" stroke="${LINE}" stroke-width="${w}" stroke-linecap="round"/>`);
    const across = (a: P, c: P, hw: number): void => {
      const u = unit(a, c);
      const len = Math.hypot(c.x - a.x, c.y - a.y);
      for (let t = 10; t < len - 4; t += 12) {
        const p = { x: a.x + u.x * t, y: a.y + u.y * t };
        band({ x: p.x - u.y * hw - u.x * 3, y: p.y + u.x * hw - u.y * 3 }, { x: p.x + u.y * hw + u.x * 3, y: p.y - u.x * hw + u.y * 3 });
      }
    };
    for (const A of b.arms) {
      across(A.a, A.b, 8);
      across(A.b, A.c, 7);
    }
    for (const L of b.legs) {
      across(L.a, L.b, 11);
      across(L.b, L.c, 9);
    }
    for (let y = sL.y + 4; y < hL.y; y += 13) {
      const t = (y - sL.y) / Math.max(1, hL.y - sL.y);
      const hw = lerp((sR.x - sL.x) / 2 + 6, (hR.x - hL.x) / 2 + 10, t);
      band({ x: cx - hw, y }, { x: cx + hw, y: y + 4 });
    }
    if (b.front) {
      for (const dy of [-26, -17, 15, 24]) {
        const hw = Math.sqrt(Math.max(0, R * R - dy * dy)) - 3;
        band({ x: H.x - hw, y: H.y + dy }, { x: H.x + hw, y: H.y + dy + 3 });
      }
      top.push(`<rect x="${n(H.x - 25)}" y="${n(H.y - 9)}" width="50" height="18" rx="8" fill="${OUT}"/>`);
      for (const s of [-1, 1]) top.push(`<circle cx="${n(H.x + s * 11)}" cy="${n(H.y)}" r="6" fill="var(--white)"/><circle cx="${n(H.x + s * 11 + s)}" cy="${n(H.y + 0.5)}" r="2.6" fill="${OUT}"/>`);
    }
    // one trailing end of the wrap, hanging from a hand
    const h = b.arms[1].c;
    const tail = `M${n(h.x)} ${n(h.y + 6)} q9 16 -1 32 q-8 12 5 26`;
    top.push(`<path d="${tail}" fill="none" stroke="${OUT}" stroke-width="${10 + RIM}" stroke-linecap="round" stroke-linejoin="round"/><path d="${tail}" fill="none" stroke="${FILL}" stroke-width="10" stroke-linecap="round"/><path d="${tail}" fill="none" stroke="${LINE}" stroke-width="2.4" stroke-dasharray="7 6"/>`);
  }

  if (wolf) {
    // fur along the sides of the body: a zig-zag edge
    for (const s of [-1, 1]) {
      const top0 = s === 1 ? sR : sL;
      const bottom = s === 1 ? hR : hL;
      const zig: P[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        zig.push({ x: lerp(top0.x, bottom.x + s * 6, t) + s * (k % 2 === 0 ? 7 : 0), y: lerp(top0.y, bottom.y, t) });
      }
      top.push(`<path d="M${pts(zig)}" fill="none" stroke="${ALT}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    // a pale belly patch
    top.push(`<ellipse cx="${n(cx)}" cy="${n(lerp(sL.y, hL.y, 0.55))}" rx="13" ry="${n((hL.y - sL.y) * 0.3)}" fill="${HOT}" opacity=".9"/>`);
    if (b.front) {
      top.push(`<path d="M${n(H.x - 17)} ${n(H.y + 12)} Q${n(H.x)} ${n(H.y - 6)} ${n(H.x + 17)} ${n(H.y + 12)} Q${n(H.x + 12)} ${n(H.y + 28)} ${n(H.x)} ${n(H.y + 28)} Q${n(H.x - 12)} ${n(H.y + 28)} ${n(H.x - 17)} ${n(H.y + 12)} Z" fill="${HOT}" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>`);
      top.push(`<ellipse cx="${n(H.x)}" cy="${n(H.y + 5)}" rx="6.5" ry="4.5" fill="${OUT}"/>`);
      top.push(`<path d="M${n(H.x - 9)} ${n(H.y + 17)} Q${n(H.x)} ${n(H.y + 23)} ${n(H.x + 9)} ${n(H.y + 17)}" fill="none" stroke="${OUT}" stroke-width="2.6" stroke-linecap="round"/>`);
      top.push(`<path d="M${n(H.x - 8)} ${n(H.y + 17)} L${n(H.x - 3.5)} ${n(H.y + 17)} L${n(H.x - 5.8)} ${n(H.y + 26)} Z M${n(H.x + 8)} ${n(H.y + 17)} L${n(H.x + 3.5)} ${n(H.y + 17)} L${n(H.x + 5.8)} ${n(H.y + 26)} Z" fill="var(--white)" stroke="${OUT}" stroke-width="1.4" stroke-linejoin="round"/>`);
      for (const s of [-1, 1]) {
        top.push(`<ellipse cx="${n(H.x + s * 13)}" cy="${n(H.y - 9)}" rx="6.5" ry="6" fill="var(--white)" stroke="${OUT}" stroke-width="2.6"/><circle cx="${n(H.x + s * 12)}" cy="${n(H.y - 8)}" r="2.6" fill="${OUT}"/>`);
        top.push(`<path d="M${n(H.x + s * 21)} ${n(H.y - 20)} L${n(H.x + s * 6)} ${n(H.y - 15)}" fill="none" stroke="${OUT}" stroke-width="3.6" stroke-linecap="round"/>`);
      }
    }
    // the inner ears
    for (const s of [-1, 1]) top.push(`<path d="M${n(H.x + s * 23)} ${n(H.y - 25)} L${n(H.x + s * 28)} ${n(H.y - 39)} L${n(H.x + s * 12)} ${n(H.y - 30)} Z" fill="${ALT}"/>`);
  }

  if (monster) {
    // a flat-top of dark hair, a scar with stitches, bolts in the neck, a mouth of stitches, eyes that do not match
    top.push(`<rect x="${n(H.x - R)}" y="${n(H.y - R + 4)}" width="${R * 2}" height="15" rx="6" fill="${OUT}"/>`);
    for (const s of [-1, 1]) top.push(`<circle cx="${n(H.x + s * (R + 2))}" cy="${n(H.y + 8)}" r="7" fill="var(--fig-gold)" stroke="${OUT}" stroke-width="3"/>`);
    // stitches down the middle of the body
    top.push(`<line x1="${n(cx)}" y1="${n(neck.y + 18)}" x2="${n(cx)}" y2="${n(hL.y)}" stroke="${LINE}" stroke-width="3.4" stroke-dasharray="7 6" stroke-linecap="round"/>`);
    if (b.front) {
      top.push(`<circle cx="${n(H.x - 14)}" cy="${n(H.y - 2)}" r="10.5" fill="var(--white)" stroke="${OUT}" stroke-width="3"/><circle cx="${n(H.x - 12)}" cy="${n(H.y - 1)}" r="4.4" fill="${OUT}"/>`);
      top.push(`<circle cx="${n(H.x + 15)}" cy="${n(H.y + 3)}" r="6" fill="var(--white)" stroke="${OUT}" stroke-width="3"/><circle cx="${n(H.x + 15)}" cy="${n(H.y + 3)}" r="2.4" fill="${OUT}"/>`);
      top.push(`<path d="M${n(H.x + 3)} ${n(H.y - 14)} L${n(H.x + 26)} ${n(H.y - 10)} M${n(H.x + 10)} ${n(H.y - 17)} L${n(H.x + 12)} ${n(H.y - 8)} M${n(H.x + 18)} ${n(H.y - 16)} L${n(H.x + 20)} ${n(H.y - 7)}" fill="none" stroke="${LINE}" stroke-width="3" stroke-linecap="round"/>`);
      const zig: P[] = [];
      for (let k = 0; k <= 6; k++) zig.push({ x: H.x - 21 + k * 7, y: H.y + 19 + (k % 2 === 0 ? 0 : 7) });
      top.push(`<path d="M${pts(zig)}" fill="none" stroke="${OUT}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/>`);
      top.push(`<path d="M${pts(zig)}" fill="none" stroke="${LINE}" stroke-width="1.6" stroke-dasharray="3 4" stroke-linecap="round"/>`);
    }
  }

  if (skeleton && b.front) {
    // a skull: big black sockets and a nose hole, a row of teeth
    for (const s of [-1, 1]) top.push(`<ellipse cx="${n(H.x + s * 12)}" cy="${n(H.y - 5)}" rx="9" ry="11" fill="${OUT}"/><circle cx="${n(H.x + s * 12 + s * 1.5)}" cy="${n(H.y - 6)}" r="2.6" fill="var(--white)"/>`);
    top.push(`<path d="M${n(H.x)} ${n(H.y + 5)} L${n(H.x - 4.5)} ${n(H.y + 14)} L${n(H.x + 4.5)} ${n(H.y + 14)} Z" fill="${OUT}"/>`);
    top.push(`<rect x="${n(H.x - 17)}" y="${n(H.y + 18)}" width="34" height="11" rx="4" fill="var(--white)" stroke="${OUT}" stroke-width="3"/><path d="M${n(H.x - 8.5)} ${n(H.y + 18)} v11 M${n(H.x)} ${n(H.y + 18)} v11 M${n(H.x + 8.5)} ${n(H.y + 18)} v11" fill="none" stroke="${OUT}" stroke-width="2.4"/>`);
  }

  return `<g data-g="body">${body.join("")}${top.join("")}</g>`;
}
