/**
 * The hall drawn in the plate's look (requirements 23.13 to 23.15): strokes in pale bone-light, inline SVG only, no images, no canvas.
 * Pure: each function returns SVG text. Every drawing gets its text form from the caller (an aria-label or a visible caption).
 */
import { stanceOf } from "../shared/figure.ts";
import { POSES } from "../shared/poses.ts";
import { fromWire, type WirePose } from "../shared/posedata.ts";
import { buildSkeleton, renderSkeleton } from "./skeleton.ts";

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

/** One costume character in a pose (the first pose when none is given). The label is its text form. */
export function costumeSvg(c: DrawnContestant, poseId: string | null, label: string, live?: WirePose | null): string {
  const id = POSES.some((p) => p.id === poseId) ? (poseId as string) : POSES[0]!.id;
  // a person with a camera moves the costume with their own joints (the numbers relayed by the server); everyone else strikes the pose
  const s = live ? stanceOf(fromWire(live)) : null;
  const model = buildSkeleton(id, 0.4, {
    cast: { quirks: c.quirks, number: c.number, card: c.card, prop: c.prop, kind: c.kind, variant: c.variant },
    ...(s ? { stance: { view: "front" as const, upper: s.upper, fore: s.fore, legs: s.legs } } : {}),
  });
  return renderSkeleton(model, label);
}

export type JudgeId = "symmetry" | "crowd" | "old";

/** A judge at the table. Seen from the stage (`front`) it has a face and a manner of its own; from the seats (`back`) only a head and shoulders. */
export function judgeSvg(id: JudgeId, view: "front" | "back"): string {
  const shoulders = `<path d="M6 34 Q8 22 22 22 Q36 22 38 34" ${STROKE}/>`;
  const head = `<circle cx="22" cy="12" r="8" ${STROKE}/>`;
  let face = "";
  if (view === "front") {
    const eyes = `<circle cx="18.5" cy="11" r="1.1" fill="var(--bone)"/><circle cx="25.5" cy="11" r="1.1" fill="var(--bone)"/>`;
    if (id === "symmetry") face = `${eyes}<path d="M22 5 V19" ${STROKE} stroke-dasharray="1.5 2"/><path d="M18 16 H26" ${STROKE}/>`;
    else if (id === "crowd") face = `${eyes}<path d="M14 12 q-4 -1 -3 4" ${STROKE}/><path d="M30 12 q4 -1 3 4" ${STROKE}/><path d="M19 16 Q22 18 25 16" ${STROKE}/>`;
    else face = `${eyes}<circle cx="25.5" cy="11" r="3" ${STROKE}/><path d="M17 16 Q22 14 27 16" ${STROKE}/>`;
  }
  const label = id === "symmetry" ? "a judge who scores only symmetry" : id === "crowd" ? "a judge who is swayed by the crowd" : "a judge who has seen everything since 1911";
  return `<svg viewBox="0 0 44 36" role="img" aria-label="${label}${view === "back" ? ", seen from behind" : ""}">${shoulders}${head}${face}</svg>`;
}

/** A small skull-masked head of a person in the seats. */
export function seatHeadSvg(name: string): string {
  const safe = name.replace(/[&<>"]/g, "");
  return `<svg viewBox="0 0 24 24" role="img" aria-label="${safe}, in the seats"><path d="M5 20 Q5 14 12 14 Q19 14 19 20" ${STROKE}/><circle cx="12" cy="8" r="5.5" ${STROKE}/><circle cx="10" cy="7.5" r="1.3" fill="var(--bone)"/><circle cx="14" cy="7.5" r="1.3" fill="var(--bone)"/><path d="M10 11 h4" ${STROKE}/></svg>`;
}
