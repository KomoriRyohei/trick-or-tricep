/**
 * The text alternative of the plate (requirements 19.6, 21.15): everything the picture says, in words, and it names the kind.
 * Pure. `side` says the pose is seen side-on (the stance table lives in the client, so the caller passes it in).
 */
import { cast } from "../copy/cast.ts";
import { en } from "../copy/en.ts";
import { monsters } from "../copy/monsters.ts";
import type { Contestant } from "./contestant.ts";
import { quirkOf } from "./quirks.ts";

/** What a kind says when it is seen side-on. The skeleton's is nearly one thin line. */
export const sideGagOf = (kind: Contestant["kind"]): string => (kind === "skeleton" ? en.alt.side : monsters[kind].side);

/** The sad prop of a contestant, in words, or undefined. */
export const propOf = (c: Pick<Contestant, "prop">): { plain: string; still: string } | undefined => (c.prop === null ? undefined : cast.props[c.prop] ?? monsters.props[c.prop]);

export function altText(c: Contestant, poseId: string, poseName: string, smug: string, reduced: boolean, side: boolean): string {
  const parts = [en.alt.pose(poseName, c.kind), en.alt.contestant(c.number, c.name, c.death)];
  if (c.kind !== "skeleton") parts.push(monsters[c.kind].xray);
  parts.push(en.alt.quirks(c.quirks.map((q) => quirkOf(q).plain)));
  if (side) parts.push(sideGagOf(c.kind));
  // the popped rib is drawn on every kind (it is a bone); the other two misreadings are the skeleton's own
  const misread = c.kind === "skeleton" || poseId === "most-muscular" ? cast.misread[poseId] : undefined;
  if (misread) parts.push(misread);
  const prop = propOf(c);
  if (prop) parts.push(en.alt.prop(prop.plain));
  parts.push(en.alt.smug(smug));
  if (reduced) parts.push(prop ? prop.still : "", en.alt.still);
  return parts.filter((s) => s !== "").join(" ");
}
