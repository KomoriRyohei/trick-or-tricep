/**
 * The hall drawn in the plate's look (requirements 23.13 to 23.15, 23.38 to 23.45): strokes in pale bone-light, inline SVG only, no
 * images, no canvas. Pure: each function returns SVG text. Every drawing gets its text form from the caller (an aria-label or a visible
 * caption).
 */
import { stanceOf } from "../shared/figure.ts";
import { POSES } from "../shared/poses.ts";
import { fromWire, type WirePose } from "../shared/posedata.ts";
import { buildSkeleton, renderSkeleton, VIEW_H, VIEW_W, type SkeletonModel } from "./skeleton.ts";

export interface DrawnContestant {
  number: number;
  name: string;
  kind: string;
  quirks: readonly string[];
  card: "pinned" | "held";
  prop: string | null;
  variant: number;
}

const STROKE = 'fill="none" stroke="var(--bone)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
/** Lines that stay one pixel wide however the drawing is stretched. */
const THIN = 'fill="none" stroke="var(--bone)" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linecap="round"';
const DARK = "#0a1622";
const safe = (s: string): string => s.replace(/[&<>"]/g, "");

/** Standing at ease: arms by the sides, feet together. What the costumes do between rounds, and without a camera. */
const EASE = { view: "front" as const, upper: [12, 12] as [number, number], fore: [10, 10] as [number, number], legs: [6, 6] as [number, number] };

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The box that holds everything a model draws (the body, the props, the number card, the quirks), strokes included. */
export function figureBounds(model: SkeletonModel): Bounds {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const at = (x: number, y: number, pad = 0): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    x0 = Math.min(x0, x - pad);
    x1 = Math.max(x1, x + pad);
    y0 = Math.min(y0, y - pad);
    y1 = Math.max(y1, y + pad);
  };
  for (const l of model.lines) {
    const p = (Number.isFinite(l.w) ? l.w : 1) / 2;
    at(l.x1, l.y1, p);
    at(l.x2, l.y2, p);
  }
  for (const c of model.circles) at(c.cx, c.cy, Number.isFinite(c.r) ? c.r : 0);
  for (const e of model.ellipses) at(e.cx, e.cy, Math.max(Number.isFinite(e.rx) ? e.rx : 0, Number.isFinite(e.ry) ? e.ry : 0));
  for (const p of model.paths) {
    const pad = (Number.isFinite(p.w) ? p.w : 1) / 2;
    for (const s of p.segs) {
      if (s[0] === "M" || s[0] === "L") at(s[1], s[2], pad);
      else if (s[0] === "Q") {
        at(s[1], s[2], pad);
        at(s[3], s[4], pad);
      }
    }
  }
  for (const t of model.texts) {
    const half = (t.size * Math.max(1, t.text.length) * 0.35) | 0;
    const dx = t.anchor === "middle" ? half : t.anchor === "end" ? 0 : half * 2;
    const dx0 = t.anchor === "middle" ? half : t.anchor === "end" ? half * 2 : 0;
    at(t.x - dx0, t.y - t.size);
    at(t.x + dx, t.y + t.size * 0.2);
  }
  if (!Number.isFinite(x0) || !Number.isFinite(x1)) return { x0: 0, y0: 0, x1: VIEW_W, y1: VIEW_H };
  return { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(VIEW_W, x1), y1: Math.min(VIEW_H, y1) };
}

/** The view box of a figure that fills its own box: the figure's bounds with a small margin, never less than a small figure. Always inside the drawing. */
export function fitViewBox(b: Bounds): { x: number; y: number; w: number; h: number } {
  const pad = 3;
  let x0 = Math.max(0, b.x0 - pad);
  let x1 = Math.min(VIEW_W, b.x1 + pad);
  let y0 = Math.max(0, b.y0 - pad);
  let y1 = Math.min(VIEW_H, b.y1 + pad);
  // a figure that is a thin line is not blown up: at least 60 wide and 100 high
  if (x1 - x0 < 60) {
    const m = (x0 + x1) / 2;
    x0 = Math.max(0, Math.min(VIEW_W - 60, m - 30));
    x1 = x0 + 60;
  }
  if (y1 - y0 < 100) {
    y0 = Math.max(0, Math.min(VIEW_H - 100, y1 - 100));
    y1 = y0 + 100;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * One costume character in a pose (the first pose when none is given; `null` is standing at ease). The label is its text form. With
 * `fit` the drawing's view box is the figure's own bounds (props and number card included), so that it fills its box without ever
 * reaching its neighbour's, with the feet at the bottom edge.
 */
export function costumeSvg(c: DrawnContestant, poseId: string | null, label: string, live?: WirePose | null, fit = false): string {
  const known = POSES.some((p) => p.id === poseId);
  const id = known ? (poseId as string) : POSES[0]!.id;
  // a person with a camera moves the costume with their own joints (the numbers relayed by the server); everyone else strikes the pose
  // or, between rounds, stands at ease
  const s = live ? stanceOf(fromWire(live)) : null;
  const stance = s ? { view: "front" as const, upper: s.upper, fore: s.fore, legs: s.legs } : known ? null : EASE;
  const model = buildSkeleton(id, 0.4, {
    cast: { quirks: c.quirks, number: c.number, card: c.card, prop: c.prop, kind: c.kind, variant: c.variant },
    ...(stance ? { stance } : {}),
  });
  const svg = renderSkeleton(model, label);
  if (!fit) return svg;
  const v = fitViewBox(figureBounds(model));
  // written to one decimal and ALWAYS rounded down, so that x + w and y + h never pass the drawing's edge by a rounding (23.41)
  const down = (n: number): string => (Math.floor(n * 10 + 1e-6) / 10).toFixed(1);
  return svg.replace(`viewBox="0 0 ${VIEW_W} ${VIEW_H}"`, `viewBox="${down(v.x)} ${down(v.y)} ${down(v.w)} ${down(v.h)}" preserveAspectRatio="xMidYMax meet"`);
}

export type JudgeId = "symmetry" | "crowd" | "old";

const JUDGE_TEXT: Record<JudgeId, string> = {
  symmetry: "a judge who scores only symmetry, with symmetric spectacles and a ruler",
  crowd: "a judge who is swayed by the crowd, turned half round to listen to the seats",
  old: "a judge who has seen everything since 1911, with a high collar and a monocle",
};

/** The card a judge holds up: hidden until the page marks the judge `data-up`; the number is written into `.cardnum`. */
const CARD = `<g class="card"><rect x="58" y="2" width="34" height="42" rx="2" fill="#f4fdff" stroke="var(--bone)" stroke-width="1.4"/><text class="cardnum" x="75" y="31" text-anchor="middle" font-size="22" font-weight="700" fill="#060d16">0</text></g>`;

/**
 * A judge at the table. Seen from the stage (`front`) the judge has a face and a manner of its own, the table in front with a name
 * plate and two score cards face down. Seen from the seats (`back`) only the head and shoulders from behind, the same manner told by
 * its outline, the table beyond. The drawing is 100 wide and 90 high; the table's slab is wider than that, so that three of them meet.
 * `.headg` turns and nods, `.pen` scribbles, `.card` is raised (all moved by the page's CSS, with a still form).
 */
export function judgeSvg(id: JudgeId, view: "front" | "back", name = ""): string {
  const label = `${JUDGE_TEXT[id]}${view === "back" ? ", seen from behind" : ""}`;
  const shoulders = `<path d="M14 90 L16 66 Q18 52 50 50 Q82 52 84 66 L86 90 Z" fill="${DARK}" ${STROKE.replace('fill="none" ', "")}/>`;
  if (view === "front") {
    const eyes = id === "crowd" ? `<circle cx="42" cy="25" r="1.6" fill="var(--bone)"/>` : `<circle cx="44" cy="25" r="1.6" fill="var(--bone)"/><circle cx="56" cy="25" r="1.6" fill="var(--bone)"/>`;
    const head =
      id === "crowd"
        ? // half round: the face is turned to one side, a big ear shows on the other
          `<ellipse cx="50" cy="26" rx="11" ry="13" fill="${DARK}" ${STROKE.replace('fill="none" ', "")}/><path d="M39 26 q-5 1 -2 5" ${STROKE}/><ellipse cx="62" cy="27" rx="4" ry="6" ${STROKE}/><path d="M60 24 q3 3 0 6" ${STROKE}/>${eyes}<path d="M40 34 q4 2 8 0" ${STROKE}/>`
        : `<circle cx="50" cy="26" r="13" fill="${DARK}" ${STROKE.replace('fill="none" ', "")}/>${eyes}<path d="M45 34 Q50 36 55 34" ${STROKE}/>`;
    const manner =
      id === "symmetry"
        ? `<circle cx="44" cy="25" r="4.6" ${STROKE}/><circle cx="56" cy="25" r="4.6" ${STROKE}/><path d="M48.6 25 H51.4" ${STROKE}/><path d="M50 8 V50" ${THIN} stroke-dasharray="1.5 2.5"/>`
        : id === "old"
          ? `<circle cx="56" cy="25" r="5.4" ${STROKE}/><path d="M60 30 Q64 40 60 52" ${THIN}/><path d="M44 34 q6 -3 12 0" ${STROKE}/><path d="M38 52 L42 38 L47 52 M62 52 L58 38 L53 52" ${STROKE}/>`
          : "";
    const pen = `<g class="pen"><path d="M44 71 L52 66" ${STROKE}/></g>`;
    const ruler = id === "symmetry" ? `<g><rect x="66" y="64" width="26" height="5" fill="none" stroke="var(--bone)" stroke-width="1"/><path d="M70 64 v2.5 M74 64 v2.5 M78 64 v2.5 M82 64 v2.5 M86 64 v2.5" ${THIN}/></g>` : "";
    return (
      `<svg class="jsvg" viewBox="0 0 100 90" preserveAspectRatio="xMidYMax meet" overflow="visible" role="img" aria-label="${safe(label)}">` +
      `<g class="body">${shoulders}</g><g class="headg">${head}${manner}</g>` +
      // the table: a slab wider than the unit, its top edge, two cards face down, the name plate, a pen
      `<g class="table"><rect x="-300" y="62" width="700" height="60" fill="#0c1a28" stroke="var(--bone)" stroke-width="1.2"/><path d="M-300 66 H400" ${THIN} opacity=".5"/>` +
      `<rect x="26" y="70" width="14" height="9" rx="1" fill="none" stroke="var(--bone)" stroke-width="1"/><path d="M28 72 L38 77 M38 72 L28 77" ${THIN} opacity=".7"/>` +
      `<rect x="58" y="70" width="14" height="9" rx="1" fill="none" stroke="var(--bone)" stroke-width="1" opacity=".0"/>` +
      `<rect x="30" y="81" width="40" height="8" rx="1" fill="#14222e" stroke="var(--bone)" stroke-width="1"/><text x="50" y="87" text-anchor="middle" font-size="5.4" fill="var(--bone)" letter-spacing=".4">${safe(name)}</text>${pen}${ruler}</g>` +
      `${CARD}</svg>`
    );
  }
  // from behind: the head lower, the table beyond (higher on the screen), the manner told by the outline
  const back =
    id === "symmetry"
      ? `<circle cx="50" cy="44" r="13" fill="${DARK}" ${STROKE.replace('fill="none" ', "")}/><path d="M50 31 V50" ${THIN} stroke-dasharray="1.5 2.5"/><path d="M22 72 L40 56" ${STROKE}/>`
      : id === "crowd"
        ? `<circle cx="52" cy="44" r="13" fill="${DARK}" ${STROKE.replace('fill="none" ', "")}/><ellipse cx="66" cy="45" rx="3.6" ry="5.6" ${STROKE}/><path d="M42 36 q8 -6 18 -1" ${THIN}/>`
        : `<circle cx="50" cy="44" r="13" fill="${DARK}" ${STROKE.replace('fill="none" ', "")}/><path d="M42 36 Q50 31 58 36" ${THIN}/><path d="M36 58 L40 44 L46 58 M64 58 L60 44 L54 58" ${STROKE}/>`;
  return (
    `<svg class="jsvg" viewBox="0 0 100 90" preserveAspectRatio="xMidYMax meet" overflow="visible" role="img" aria-label="${safe(label)}">` +
    `<g class="table"><rect x="-300" y="14" width="700" height="14" fill="#0c1a28" stroke="var(--bone)" stroke-width="1.2"/><path d="M-300 18 H400" ${THIN} opacity=".5"/></g>` +
    `<g class="body">${shoulders}</g><g class="headg">${back}</g>${CARD}</svg>`
  );
}

/** A small skull-masked head of a person in the seats. */
export function seatHeadSvg(name: string): string {
  return `<svg viewBox="0 0 24 24" role="img" aria-label="${safe(name)}, in the seats"><path d="M3 24 Q3 15 12 15 Q21 15 21 24" fill="${DARK}" ${STROKE}/><circle cx="12" cy="9" r="6.4" fill="${DARK}" ${STROKE}/><circle cx="9.6" cy="8.4" r="1.5" fill="var(--bone)"/><circle cx="14.4" cy="8.4" r="1.5" fill="var(--bone)"/><path d="M9.6 12.6 h4.8 M11 11.6 v2 M13 11.6 v2" ${THIN}/></svg>`;
}

/** An empty seat: a folded seat and its back, in thin lines. */
export function emptySeatSvg(): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 22 V12 Q5 8 12 8 Q19 8 19 12 V22 M5 18 H19" ${THIN} opacity=".55"/></svg>`;
}

/** The curved rows behind the judges, seen from the stage (stretched to the scene, with lines that stay thin). */
export function seatRowsSvg(ys: readonly number[]): string {
  const arcs = ys.map((y, i) => `<path d="M2 ${y + 4} Q50 ${y - 4} 98 ${y + 4}" ${THIN} opacity="${0.18 + i * 0.07}"/>`).join("");
  return `<svg class="scenebg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${arcs}</svg>`;
}

/** The stage seen from the seats: a back curtain in folds with a valance, a raised floor, lines running to the front edge. */
export function curtainSvg(): string {
  const folds: string[] = [];
  for (let x = 0; x <= 100; x += 5) folds.push(`<path d="M${x} 8 Q${x + 2} 30 ${x} 62" ${THIN} opacity="${x % 10 === 0 ? 0.3 : 0.16}"/>`);
  const valance = Array.from({ length: 10 }, (_, i) => `<path d="M${i * 10} 0 V6 Q${i * 10 + 5} 13 ${i * 10 + 10} 6 V0" ${THIN} opacity=".5"/>`).join("");
  const floor = `<path d="M0 64 H100 V100 H0 Z" fill="#0b1a28" opacity=".85"/><path d="M0 64 H100" ${THIN} opacity=".8"/>` + [10, 30, 50, 70, 90].map((x) => `<path d="M${50 + (x - 50) * 0.35} 64 L${x * 1.2 - 10} 100" ${THIN} opacity=".18"/>`).join("");
  return `<svg class="scenebg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${folds.join("")}${valance}${floor}</svg>`;
}

/** The heads of the row in front of the audience, from behind, cut by the bottom edge: it reads as "from the seats". */
export function frontRowSvg(): string {
  const heads = [8, 24, 41, 59, 76, 92]
    .map((x, i) => `<g transform="translate(0 ${i % 2 === 0 ? 0 : 2})"><circle cx="${x}" cy="11" r="6" fill="${DARK}" ${THIN}/><path d="M${x - 10} 20 Q${x - 9} 14 ${x} 14 Q${x + 9} 14 ${x + 10} 20" fill="${DARK}" ${THIN}/></g>`)
    .join("");
  return `<svg class="frontrow" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">${heads}</svg>`;
}
