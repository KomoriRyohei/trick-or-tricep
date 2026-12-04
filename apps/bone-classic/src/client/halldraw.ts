/**
 * The hall drawn as a party (requirements 23.13 to 23.15, 23.38 to 23.45, 24): chunky shapes with thick near-black outlines and flat
 * fills in the page's palette (palette variables only, defined in hall.html), inline SVG only, no images, no canvas. Pure: each function
 * returns SVG text. Every drawing gets its text form from the caller (an aria-label or a visible caption).
 */
import { stanceOf } from "../shared/figure.ts";
import { POSES } from "../shared/poses.ts";
import { fromWire, type WirePose } from "../shared/posedata.ts";
import { BODY_PAD, HEAD_R } from "./costumebody.ts";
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

/** The outline of a drawing in a box about 100 units wide (the judges): 2.4 units is about 3 px where they are shown. */
const O = 'stroke="var(--outline)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
/** The same for a box about 24 units wide (a head in the seats). */
const O24 = 'stroke="var(--outline)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
/** The same for a box about 40 units wide (the moon, the bats). */
const O40 = 'stroke="var(--outline)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
/** Lines that stay 3 px wide however a drawing is stretched (the scenery drawn to fill a box). */
const FAT = 'stroke="var(--outline)" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"';
const safe = (s: string): string => s.replace(/[&<>"]/g, "");
/** A small number from a name, so that the same person always gets the same mask and seat. */
const hashOf = (s: string): number => {
  let h = 7;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return h;
};
const ACCENTS = ["accent1", "accent2", "accent3"] as const;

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
  // the chunky body: every joint with the width of a limb, the big head, the wolf's tail, the mummy's trailing end
  const bd = model.body;
  if (bd) {
    for (const l of [...bd.arms, ...bd.legs]) for (const p of [l.a, l.b, l.c]) at(p.x, p.y, BODY_PAD);
    at(bd.head.x, bd.head.y, HEAD_R + 4);
    if (bd.kind === "werewolf") at(bd.cx + 62, bd.pelvis.y + 56, 14);
    if (bd.kind === "mummy") at(bd.arms[1].c.x + 4, bd.arms[1].c.y + 66, 10);
    for (const l of bd.legs) at(l.c.x, l.c.y + 6, 20);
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
  // the costume's colours come from a class on the drawing (`k-skeleton`, `k-mummy`, ...: hall.html)
  const svg = renderSkeleton(model, label).replace("<svg ", `<svg class="fig k-${c.kind.replace(/[^a-z]/g, "")}" `);
  if (!fit) return svg;
  const v = fitViewBox(figureBounds(model));
  // written to one decimal and ALWAYS rounded down, so that x + w and y + h never pass the drawing's edge by a rounding (23.41)
  const down = (n: number): string => (Math.floor(n * 10 + 1e-6) / 10).toFixed(1);
  // The five stand shoulder to shoulder, so the view box is as wide as the body (head, torso, legs) and as tall as the whole figure:
  // that is what makes each as tall as its column allows. An arm that reaches out past it is not clipped (the page lets the drawing
  // overflow its own box, so a flexed arm is drawn over the neighbour's space). The box stays inside the drawing, and 60 wide at least.
  const half = 54;
  const w = model.body ? half * 2 : v.w;
  const x = model.body ? Math.max(0, Math.min(VIEW_W - w, model.body.cx - half)) : v.x;
  return svg.replace(`viewBox="0 0 ${VIEW_W} ${VIEW_H}"`, `viewBox="${down(x)} ${down(v.y)} ${down(w)} ${down(v.h)}" preserveAspectRatio="xMidYMax meet"`);
}

export type JudgeId = "symmetry" | "crowd" | "old";

const JUDGE_TEXT: Record<JudgeId, string> = {
  symmetry: "a judge who scores only symmetry, with symmetric spectacles and a ruler",
  crowd: "a judge who is swayed by the crowd, turned half round to listen to the seats",
  old: "a judge who has seen everything since 1911, with a high collar and a monocle",
};

/** What tells the three apart even in one colour: a jacket and a hair colour each (and a flat-top, a big ear and bow, a top hat). */
const JACKET: Record<JudgeId, string> = { symmetry: "accent2", crowd: "accent3", old: "accent1" };
const HAIR: Record<JudgeId, string> = { symmetry: "accent1", crowd: "accent2", old: "white" };

/**
 * The judges' drawing box: 100 wide, 104 high (14 units of head room for hats and the raised card). The svg clips to it, so that a
 * table drawn wider than the box ends at the judge's own column and never covers a neighbour.
 */
const JVIEW = 'viewBox="0 -14 100 104" preserveAspectRatio="xMidYMax meet"';

/** The card a judge holds up: hidden until the page marks the judge `data-up`; the number is written into `.cardnum`. Big, tilted, white. */
const CARD = `<g class="card"><g transform="rotate(6 78 20)"><rect x="57" y="-8" width="42" height="52" rx="6" fill="var(--white)" ${O}/><text class="cardnum" x="78" y="30" text-anchor="middle" font-size="30" font-weight="600" fill="var(--ink)">0</text></g></g>`;

/** A big friendly eye. */
const eye = (x: number, y = 26): string =>
  `<circle cx="${x}" cy="${y}" r="3.6" fill="var(--white)" stroke="var(--outline)" stroke-width="1.4"/><circle cx="${x}" cy="${y + 0.6}" r="1.7" fill="var(--outline)"/>`;

/** A tablecloth band: cream with pink stripes and a thick top edge. It is wider than the judge's box, which clips it. */
function cloth(y: number, h: number): string {
  const stripes: string[] = [];
  for (let x = -96; x < 200; x += 16) stripes.push(`<rect x="${x}" y="${y}" width="7" height="${h}" fill="var(--accent3)"/>`);
  return `<rect x="-300" y="${y}" width="700" height="${h}" fill="var(--panel)"/>${stripes.join("")}<path d="M-300 ${y} H400" fill="none" ${O}/>`;
}

/**
 * A judge at the party table. Seen from the stage (`front`) the judge has a big friendly-odd face of its own, the tablecloth in front
 * with a tilted name sign and a pen. Seen from the seats (`back`) the head and shoulders from behind, told apart by hair and hats, the
 * table beyond. `.headg` turns and nods, `.pen` scribbles, `.card` is raised (all moved by the page's CSS, with a still form).
 */
export function judgeSvg(id: JudgeId, view: "front" | "back", name = ""): string {
  const label = `${JUDGE_TEXT[id]}${view === "back" ? ", seen from behind" : ""}`;
  const jacket = `var(--${JACKET[id]})`;
  const hair = `var(--${HAIR[id]})`;
  const shoulders = `<path d="M12 90 L15 66 Q18 52 50 50 Q82 52 85 66 L88 90 Z" fill="${jacket}" ${O}/>`;
  if (view === "front") {
    const face = `<circle cx="50" cy="26" r="14" fill="var(--panel)" ${O}/>`;
    let collar = "";
    let head: string;
    if (id === "symmetry") {
      // a flat-top, round spectacles, a dashed line down the middle: symmetry
      head =
        `${face}<path d="M37 17 L38 3 L62 3 L63 17 Q50 12 37 17 Z" fill="${hair}" ${O}/>${eye(44)}${eye(56)}` +
        `<circle cx="44" cy="26" r="6" fill="none" ${O}/><circle cx="56" cy="26" r="6" fill="none" ${O}/><path d="M50 26 H50" ${O}/>` +
        `<path d="M44 34 Q50 38 56 34" fill="none" ${O}/><path d="M50 -10 V52" fill="none" stroke="var(--outline)" stroke-width="1.2" stroke-dasharray="2.5 3"/>`;
    } else if (id === "crowd") {
      // turned half round to listen: the eyes look to one side, one very big ear on the other, a bow in the hair
      head =
        `<ellipse cx="66" cy="27" rx="6" ry="9" fill="var(--panel)" ${O}/><path d="M64 23 Q68 27 64 32" fill="none" ${O}/>${face}` +
        `<path d="M38 18 Q42 6 54 8 Q62 10 62 18 Q50 13 38 18 Z" fill="${hair}" ${O}/>` +
        `<path d="M38 10 L29 5 L29 15 Z M38 10 L47 5 L47 15 Z" fill="var(--accent1)" ${O}/><circle cx="38" cy="10" r="2.2" fill="var(--accent1)" ${O}/>` +
        `${eye(40)}${eye(51)}<path d="M38 34 Q44 37 49 34" fill="none" ${O}/>`;
    } else {
      // seen everything since 1911: a top hat, a monocle on a chain, a big white moustache, a high collar
      collar = `<path d="M34 52 L40 37 L48 52 Z M66 52 L60 37 L52 52 Z" fill="var(--white)" ${O}/>`;
      head =
        `${face}<rect x="33" y="10" width="34" height="6" rx="3" fill="var(--ink)" ${O}/><rect x="39" y="-8" width="22" height="20" rx="3" fill="var(--ink)" ${O}/><rect x="39" y="4" width="22" height="5" fill="var(--accent1)" stroke="var(--outline)" stroke-width="1.4"/>` +
        `${eye(44)}${eye(56)}<circle cx="56" cy="26" r="6" fill="none" ${O}/><path d="M61 31 Q66 40 62 52" fill="none" stroke="var(--outline)" stroke-width="1.4"/>` +
        `<path d="M40 33 Q45 29 50 33 Q55 29 60 33 Q55 38 50 35 Q45 38 40 33 Z" fill="var(--white)" ${O}/>`;
    }
    const pen = `<g class="pen"><path d="M44 71 L53 65" fill="none" stroke="var(--outline)" stroke-width="4.4" stroke-linecap="round"/><path d="M44 71 L53 65" fill="none" stroke="var(--accent1)" stroke-width="2" stroke-linecap="round"/></g>`;
    const ruler =
      id === "symmetry"
        ? `<g><rect x="62" y="66" width="30" height="7" rx="1.5" fill="var(--accent2)" ${O}/><path d="M67 66 v3 M72 66 v3 M77 66 v3 M82 66 v3 M87 66 v3" fill="none" stroke="var(--outline)" stroke-width="1.2"/></g>`
        : "";
    return (
      `<svg class="jsvg" ${JVIEW} role="img" aria-label="${safe(label)}">` +
      `<g class="body">${shoulders}${collar}</g><g class="headg">${head}</g>` +
      // the table: a cloth with stripes, a tilted name sign, a pen
      `<g class="table">${cloth(62, 70)}` +
      `<g transform="rotate(-3 50 80)"><rect x="20" y="74" width="60" height="13" rx="3" fill="var(--accent2)" ${O}/><text x="50" y="83.6" text-anchor="middle" font-size="6.2" font-weight="600" fill="var(--ink)">${safe(name)}</text></g>${pen}${ruler}</g>` +
      `${CARD}</svg>`
    );
  }
  // from behind: the head lower, the table beyond (higher on the screen), told apart by hair and hats
  const base = `<circle cx="50" cy="44" r="14" fill="${hair}" ${O}/>`;
  const back =
    id === "symmetry"
      ? `${base}<path d="M36 38 L37 22 L63 22 L64 38 Z" fill="${hair}" ${O}/><path d="M50 12 V58" fill="none" stroke="var(--outline)" stroke-width="1.2" stroke-dasharray="2.5 3"/><path d="M60 66 L90 50" fill="none" stroke="var(--outline)" stroke-width="6" stroke-linecap="round"/><path d="M60 66 L90 50" fill="none" stroke="var(--accent2)" stroke-width="3" stroke-linecap="round"/>`
      : id === "crowd"
        ? `<ellipse cx="66" cy="45" rx="5.5" ry="8" fill="var(--panel)" ${O}/>${base}<path d="M50 31 L41 26 L41 36 Z M50 31 L59 26 L59 36 Z" fill="var(--accent1)" ${O}/><circle cx="50" cy="31" r="2.2" fill="var(--accent1)" ${O}/>`
        : `${base}<rect x="33" y="30" width="34" height="6" rx="3" fill="var(--ink)" ${O}/><rect x="39" y="10" width="22" height="22" rx="3" fill="var(--ink)" ${O}/><rect x="39" y="23" width="22" height="5" fill="var(--accent1)" stroke="var(--outline)" stroke-width="1.4"/>`;
  return (
    `<svg class="jsvg" ${JVIEW} role="img" aria-label="${safe(label)}">` +
    `<g class="table">${cloth(14, 14)}</g>` +
    `<g class="body">${shoulders}</g><g class="headg">${back}</g>${CARD}</svg>`
  );
}

/** A round head of a person in the seats, in a paper mask (cat ears or none, a colour of its own), in a cinema seat. */
export function seatHeadSvg(name: string): string {
  const h = hashOf(name);
  const mask = `var(--${ACCENTS[h % 3]})`;
  const seat = `var(--${ACCENTS[(h + 1) % 3]})`;
  const ears = h % 2 === 0 ? `<path d="M6.4 5.4 L5.6 1 L9.8 3.4 Z M17.6 5.4 L18.4 1 L14.2 3.4 Z" fill="${mask}" ${O24}/>` : "";
  return (
    `<svg viewBox="0 0 24 24" role="img" aria-label="${safe(name)}, in the seats">` +
    `<path d="M1.5 24 V15 Q1.5 11 6 11 H18 Q22.5 11 22.5 15 V24 Z" fill="${seat}" ${O24}/>` +
    `<path d="M6 24 Q6 17.5 12 17.5 Q18 17.5 18 24 Z" fill="var(--ground)" ${O24}/>${ears}` +
    `<circle cx="12" cy="9.4" r="6.6" fill="${mask}" ${O24}/>` +
    `<circle cx="9.6" cy="8.8" r="1.9" fill="var(--white)" stroke="var(--outline)" stroke-width="1"/><circle cx="14.4" cy="8.8" r="1.9" fill="var(--white)" stroke="var(--outline)" stroke-width="1"/>` +
    `<circle cx="9.8" cy="9" r=".8" fill="var(--outline)"/><circle cx="14.2" cy="9" r=".8" fill="var(--outline)"/>` +
    `<path d="M9.4 12.4 Q12 14.6 14.6 12.4" fill="none" stroke="var(--outline)" stroke-width="1.2" stroke-linecap="round"/></svg>`
  );
}

const SUIT_WORDS: Record<string, string> = { skeleton: "the skeleton suit", mummy: "the mummy wrap", werewolf: "the werewolf suit", monster: "the stitched suit" };

/**
 * A person seated, drawn as a small Halloween costume character seen from the stage (25.6): the kind is a function of the name
 * (`kindOfPerson`), the colours come from the costume's class (`k-<kind>`, hall.html), the seat back behind it is the person's own.
 */
export function seatedSvg(kind: string, name: string): string {
  const k = Object.hasOwn(SUIT_WORDS, kind) ? kind : "skeleton";
  const seat = `var(--${ACCENTS[hashOf(name) % 3]})`;
  const back = `<path d="M1.5 26 V16 Q1.5 12 6 12 H18 Q22.5 12 22.5 16 V26 Z" fill="${seat}" ${O24}/>`;
  const shoulders = `<path d="M3.5 26 V19 Q3.5 15 8 15 H16 Q20.5 15 20.5 19 V26 Z" fill="var(--fig-fill)" ${O24}/>`;
  const eyes = (y: number, r = 1.7): string =>
    `<circle cx="9.3" cy="${y}" r="${r}" fill="var(--white)" stroke="var(--outline)" stroke-width="1"/><circle cx="14.7" cy="${y}" r="${r}" fill="var(--white)" stroke="var(--outline)" stroke-width="1"/><circle cx="9.5" cy="${y + 0.2}" r=".75" fill="var(--outline)"/><circle cx="14.5" cy="${y + 0.2}" r=".75" fill="var(--outline)"/>`;
  let body = "";
  if (k === "skeleton") {
    // a white skull over a black suit with a bone print
    body =
      `<path d="M12 15 V26 M8 17.5 H16 M8.5 21 H15.5" fill="none" stroke="var(--fig-line)" stroke-width="1.3" stroke-linecap="round"/>` +
      `<circle cx="12" cy="9" r="6.6" fill="var(--fig-face)" ${O24}/><ellipse cx="9.4" cy="8.4" rx="2" ry="2.4" fill="var(--outline)"/><ellipse cx="14.6" cy="8.4" rx="2" ry="2.4" fill="var(--outline)"/>` +
      `<path d="M11 11.2 L13 11.2 L12 12.8 Z" fill="var(--outline)"/><path d="M8.6 13.8 H15.4 M10.3 13 V14.6 M12 13 V14.6 M13.7 13 V14.6" fill="none" stroke="var(--outline)" stroke-width="1" stroke-linecap="round"/>`;
  } else if (k === "mummy") {
    // wrapped in cream bandages with lime shadows, two eyes in a gap
    body =
      `<path d="M3.5 19 L20.5 22 M3.5 23 L20.5 25.5" fill="none" stroke="var(--fig-body)" stroke-width="1.4"/>` +
      `<circle cx="12" cy="9" r="6.8" fill="var(--fig-face)" ${O24}/><path d="M5.6 6.6 L18.4 9.6 M5.4 10.6 L18.6 13.2" fill="none" stroke="var(--fig-body)" stroke-width="1.5" stroke-linecap="round"/>${eyes(8.6, 1.6)}`;
  } else if (k === "werewolf") {
    // fur, pointed ears and a snout
    body =
      `<path d="M5.5 5.5 L5.8 .8 L10 3.2 Z M18.5 5.5 L18.2 .8 L14 3.2 Z" fill="var(--fig-alt)" ${O24}/>` +
      `<circle cx="12" cy="9" r="6.8" fill="var(--fig-face)" ${O24}/>${eyes(7.8, 1.5)}<ellipse cx="12" cy="12.2" rx="3.8" ry="2.8" fill="var(--fig-hot)" ${O24}/><ellipse cx="12" cy="10.8" rx="1.3" ry=".9" fill="var(--outline)"/>`;
  } else {
    // the stitched suit: a flat-topped lime head with bolts and a seam
    body =
      `<path d="M7 15 L9.4 17 L11.6 15 L14 17 L16.4 15" fill="none" stroke="var(--fig-line)" stroke-width="1.2" stroke-linecap="round"/>` +
      `<rect x="2.6" y="7" width="3" height="5" rx="1" fill="var(--fig-hot)" ${O24}/><rect x="18.4" y="7" width="3" height="5" rx="1" fill="var(--fig-hot)" ${O24}/>` +
      `<rect x="5.2" y="1.8" width="13.6" height="13" rx="3" fill="var(--fig-face)" ${O24}/><path d="M5.6 4.6 H18.4 V1.8 H5.6 Z" fill="var(--fig-alt)" ${O24}/>` +
      `<path d="M7.4 6.8 L9.2 8 L11 6.8 L12.8 8 L14.6 6.8 L16.4 8" fill="none" stroke="var(--fig-line)" stroke-width="1.1" stroke-linecap="round"/>${eyes(10, 1.5)}<path d="M9.6 13 H14.4" fill="none" stroke="var(--outline)" stroke-width="1.2" stroke-linecap="round"/>`;
  }
  return `<svg class="seated k-${k}" viewBox="0 0 24 26" role="img" aria-label="${safe(name)}, in the seats, dressed as ${SUIT_WORDS[k]}">${back}${shoulders}${body}</svg>`;
}

/**
 * A member of the crowd (25.5): a simple figure in a seat nobody holds, drawing only. It may hold a paper fan up on a stick (`.cfan`)
 * and the small light of a phone (`.plight`); with `data-lively` on the plate every fan is up and the lights sway (the posedown, 25.16).
 */
export function crowdSvg(tone: number, fan: boolean, light: boolean): string {
  const c = `var(--${ACCENTS[Math.abs(Math.floor(tone)) % 3]})`;
  const fanned = fan
    ? `<g class="cfan"><path d="M19 17 L21 6" fill="none" ${O24}/><circle cx="21" cy="4.5" r="4.2" fill="var(--${ACCENTS[(Math.abs(Math.floor(tone)) + 1) % 3]})" ${O24}/><path d="M18.4 4.6 H23.6" fill="none" stroke="var(--outline)" stroke-width="1"/></g>`
    : "";
  const lit = light ? `<g class="plight"><rect x="2.4" y="8" width="4.2" height="6.4" rx="1" fill="var(--white)" ${O24}/><rect x="3.3" y="9" width="2.4" height="3.6" fill="var(--accent2)"/></g>` : "";
  return (
    `<svg class="crowdfig" viewBox="0 0 24 28" aria-hidden="true">${fanned}` +
    `<path d="M2.5 28 V21 Q2.5 16.5 8 16.5 H16 Q21.5 16.5 21.5 21 V28 Z" fill="${c}" ${O24}/>` +
    `<circle cx="12" cy="10.8" r="5.8" fill="var(--panel)" ${O24}/><circle cx="10" cy="10.2" r=".9" fill="var(--outline)"/><circle cx="14" cy="10.2" r=".9" fill="var(--outline)"/>` +
    `<path d="M10.2 13 Q12 14.4 13.8 13" fill="none" stroke="var(--outline)" stroke-width="1" stroke-linecap="round"/>${lit}</svg>`
  );
}

/** The fan a supporter holds up for the athlete (25.8): a paper fan on a stick with the athlete's number on it. */
export function fanSvg(number: number): string {
  const n = Math.max(0, Math.min(99, Math.floor(Number.isFinite(number) ? number : 0)));
  return (
    `<svg class="fan" viewBox="0 0 30 40" role="img" aria-label="a fan with the number ${n}">` +
    `<path d="M15 22 V39" fill="none" stroke="var(--outline)" stroke-width="4" stroke-linecap="round"/><path d="M15 22 V39" fill="none" stroke="var(--accent1)" stroke-width="1.6" stroke-linecap="round"/>` +
    `<circle cx="15" cy="12.5" r="11.5" fill="var(--accent2)" stroke="var(--outline)" stroke-width="2.4"/>` +
    `<text x="15" y="19" text-anchor="middle" font-size="17" font-weight="600" fill="var(--ink)">${n}</text></svg>`
  );
}

/** An empty seat: a cinema seat with its cushion tipped up. */
export function emptySeatSvg(): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 23 V13 Q2 6 8.5 6 H15.5 Q22 6 22 13 V23 Z" fill="var(--accent3)" ${O24}/><path d="M6 14 H18" fill="none" ${O24}/><path d="M6 19 H18" fill="none" stroke="var(--outline)" stroke-width="1.2" stroke-dasharray="1.5 2.5"/></svg>`;
}

/** The curved rows behind the judges, seen from the stage: bands of colourful cinema seat backs, one per row, with seat dividers. */
export function seatRowsSvg(ys: readonly number[]): string {
  // the athlete's hall (25.20): one vanishing point at (50, 30). A dark hall with a little haze, aisles that converge to the point, a
  // faint line for each row of seats, and the stage floor in the bottom band (80 % to 100 %) with boards that converge to the same point.
  const VPX = 50;
  const VPY = 30;
  const HAIR = 'fill="none" stroke-width="1.2" vector-effect="non-scaling-stroke" stroke-linecap="round"';
  const hall = `<rect x="0" y="0" width="100" height="80" fill="var(--outline)"/><rect x="0" y="0" width="100" height="30" fill="var(--ground)" opacity=".5"/>`;
  // haze around the far end of the hall: stacked flat bands, the densest at the vanishing point
  const haze = [34, 24, 14].map((h, i) => `<rect x="0" y="${VPY - h / 2}" width="100" height="${h}" fill="var(--ground-2)" opacity="${0.1 + i * 0.05}"/>`).join("");
  // aisle lines from the vanishing point down to the floor's edge
  const aisle = [-30, 8, 92, 130].map((x) => `<path d="M${VPX} ${VPY} L${x} 80" stroke="var(--ground-2)" opacity=".7" ${HAIR}/>`).join("");
  const rows = ys.filter((y) => Number.isFinite(y)).map((y) => `<path d="M0 ${y} H100" stroke="var(--ground)" opacity=".8" ${HAIR}/>`).join("");
  // the floor: boards run from the edge of the floor towards the vanishing point; the seams between them are closer together far away
  const boards = [-90, -60, -30, 0, 30, 60, 90, 120, 150, 180]
    .map((x80) => {
      const at = (y: number): number => VPX + ((x80 - VPX) * (y - VPY)) / (80 - VPY);
      return `<path d="M${at(80).toFixed(2)} 80 L${at(100).toFixed(2)} 100" stroke="var(--outline)" ${HAIR}/>`;
    })
    .join("");
  const seams = [84, 90, 100].map((y) => `<path d="M0 ${y} H100" stroke="var(--outline)" opacity=".7" ${HAIR}/>`).join("");
  const floor = `<rect x="0" y="80" width="100" height="20" fill="var(--ground-2)"/>${boards}${seams}<path d="M0 80 H100" stroke="var(--accent1)" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  return `<svg class="scenebg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${hall}${haze}${aisle}${rows}${floor}</svg>`;
}

/** A drape of curtain in stripes with a scalloped hem. */
function drape(x0: number, n: number, w: number): string {
  let stripes = "";
  let hem = `M${x0} 0 V56`;
  for (let i = 0; i < n; i++) {
    stripes += `<path d="M${x0 + i * w} 0 H${x0 + (i + 1) * w} V56 q${-w / 2} 10 ${-w} 0 Z" fill="var(--${i % 2 === 0 ? "accent3" : "panel"})"/>`;
    hem += ` q${w / 2} 10 ${w} 0`;
  }
  return `${stripes}<path d="${hem} V0" fill="none" ${FAT}/>`;
}

/**
 * The stage seen from the seats: a back wall with coloured spotlight cones, striped scalloped curtains, a scalloped valance, bunting,
 * and a checker floor; then the moon and the bats (drawn on their own so that they are not stretched). Every part of the first svg
 * is stretched to the scene; `FAT` lines stay 3 px.
 */
export function curtainSvg(): string {
  const wall = `<rect x="0" y="0" width="100" height="64" fill="var(--ground)"/>`;
  const cones =
    `<path d="M20 8 L8 64 L32 64 Z" fill="var(--accent2)" opacity=".22"/><path d="M50 8 L38 64 L62 64 Z" fill="var(--accent1)" opacity=".2"/><path d="M80 8 L68 64 L92 64 Z" fill="var(--accent3)" opacity=".24"/>`;
  const drapes = drape(0, 4, 5.5) + drape(78, 4, 5.5);
  let valance = `M0 0 H100 V8`;
  for (let i = 0; i < 20; i++) valance += ` q-2.5 8 -5 0`;
  valance += " Z";
  const bunting: string[] = [`<path d="M0 17 Q50 29 100 17" fill="none" ${FAT}/>`];
  for (let i = 1; i < 10; i++) {
    const t = i / 10;
    const x = 100 * t;
    const y = 17 + 24 * t * (1 - t);
    bunting.push(`<path d="M${(x - 3).toFixed(1)} ${(y - 0.5).toFixed(1)} L${(x + 3).toFixed(1)} ${(y - 0.5).toFixed(1)} L${x.toFixed(1)} ${(y + 7).toFixed(1)} Z" fill="var(--${ACCENTS[i % 3]})" ${FAT}/>`);
  }
  let floor = "";
  for (let r = 0; r < 3; r++) for (let c = 0; c < 12; c++) floor += `<rect x="${(c * 100) / 12}" y="${64 + r * 12}" width="${100 / 12}" height="12" fill="var(--${(r + c) % 2 === 0 ? "ground-2" : "accent1"})"/>`;
  const floorEdge = `<path d="M0 64 H100" fill="none" ${FAT}/>`;
  const moon =
    `<svg class="deco deco-l" viewBox="0 0 40 40" aria-hidden="true"><circle cx="18" cy="22" r="14" fill="var(--panel)" ${O40}/><circle cx="13" cy="17" r="3.2" fill="var(--mute-ground)" ${O40}/><circle cx="23" cy="27" r="2.4" fill="var(--mute-ground)" ${O40}/>` +
    `<path d="M34 4 L36 9 L41 9.4 L37.2 12.6 L38.4 17.6 L34 15 L29.6 17.6 L30.8 12.6 L27 9.4 L32 9 Z" fill="var(--accent2)" ${O40}/></svg>`;
  const bat = `<path d="M20 22 Q12 10 2 14 Q6 18 5 24 Q10 20 14 26 Q17 22 20 26 Q23 22 26 26 Q30 20 35 24 Q34 18 38 14 Q28 10 20 22 Z" fill="var(--ink)" ${O40}/><circle cx="18" cy="19" r="1.2" fill="var(--white)"/><circle cx="22" cy="19" r="1.2" fill="var(--white)"/>`;
  const bats = `<svg class="deco deco-r" viewBox="0 0 40 40" aria-hidden="true">${bat}<path d="M8 4 L10 9 L15 9.4 L11.2 12.6 L12.4 17.6 L8 15 L3.6 17.6 L4.8 12.6 L1 9.4 L6 9 Z" fill="var(--accent3)" ${O40}/></svg>`;
  return (
    `<svg class="scenebg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${wall}${cones}${floor}${floorEdge}${drapes}` +
    `<path d="${valance}" fill="var(--accent1)" ${FAT}/>${bunting.join("")}</svg>${moon}${bats}`
  );
}

/** The heads of the row in front of the audience, from behind, cut by the bottom edge: it reads as "from the seats". */
export function frontRowSvg(): string {
  // the row directly in front (25.22): four large back-of-head silhouettes with ears, necks and shoulders, almost black-purple, cut by the
  // bottom edge. The leftmost holds up a big round fan, the rightmost a phone. The page blurs the whole drawing (the `near` layer).
  // solid, almost black-purple (`ink` on the scene's `outline`), with a thin rim of the stage's light along the top edge of the head and shoulders
  const SOLID = 'fill="var(--ink)" stroke="var(--ink)" stroke-width="1" stroke-linejoin="round"';
  const RIMLIGHT = 'fill="none" stroke="var(--mute-ground)" stroke-width="1.3" stroke-linecap="round" opacity=".85"';
  const person = (x: number, lean: number): string =>
    `<g transform="translate(${x} 7)"><path d="M-27 44 Q-28 24 -11 22 L11 22 Q28 24 27 44 Z" ${SOLID}/>` +
    `<rect x="-6" y="16" width="12" height="10" rx="3" ${SOLID}/>` +
    `<ellipse cx="${-11.6 + lean}" cy="10" rx="2.2" ry="3.6" ${SOLID}/><ellipse cx="${11.6 + lean}" cy="10" rx="2.2" ry="3.6" ${SOLID}/>` +
    `<ellipse cx="${lean}" cy="9" rx="11.5" ry="13.5" ${SOLID}/>` +
    `<path d="M${lean - 9} 3.5 Q${lean} -3.5 ${lean + 9} 3.5" ${RIMLIGHT}/><path d="M-24 28 Q-22 23.5 -11 22.5 M11 22.5 Q22 23.5 24 28" ${RIMLIGHT}/></g>`;
  const fan =
    `<g class="ffan"><path d="M13 27 L9 13" fill="none" stroke="var(--outline)" stroke-width="2.4" stroke-linecap="round"/>` +
    `<circle cx="8" cy="7" r="10" fill="var(--accent1)" stroke="var(--outline)" stroke-width="1.6"/><path d="M8 7 L1.5 1 M8 7 L14.5 1 M8 7 H-1 M8 7 H17" fill="none" stroke="var(--outline)" stroke-width="1"/></g>`;
  const phone = `<g class="fph"><path d="M85 27 L89 15" fill="none" stroke="var(--outline)" stroke-width="2.4" stroke-linecap="round"/><rect x="87" y="2" width="7" height="13" rx="1.5" fill="var(--cyan)" stroke="var(--outline)" stroke-width="1.2"/></g>`;
  return `<svg class="frontrow" viewBox="0 0 100 40" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${person(20, -1)}${person(42, 1)}${person(64, -1.5)}${person(86, 0.5)}${fan}${phone}</svg>`;
}
