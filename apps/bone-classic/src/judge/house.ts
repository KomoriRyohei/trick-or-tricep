import { poseById, POSES } from "../shared/poses.ts";
import { MAX } from "../shared/score.ts";
import type { Judgement } from "./parse.ts";

/**
 * The house judge: keyword and pattern rules, no model, no clock, no randomness. It answers when the AI is unavailable,
 * answers badly, or the free daily allocation is used up. It is plainer than the AI and says so (the result names it).
 */

/** Ideas that roast a skeleton for being bones. Each idea counts once. */
const IDEAS: readonly RegExp[] = [
  /see[- ]?through|transparent|invisible|x[- ]?ray|can see (the|your)|window|glass/,
  /rattl|clatter|clack|jangl|shak(e|es|ing)|xylophon|maraca|chime/,
  /hollow|empty|vacant|echo/,
  /calcium|marrow|milk|chalk|bone dry/,
  /no (body|flesh|meat|muscle|skin|organs|guts)|zero percent|0 percent|bodiless|nobody|fleshless|bare bones?|just bones|all bones|no body/,
  /\b(ribs?|rib ?cage|spine|skull|vertebra\w*|pelvis|femur|tibia|bones?|skeleton|skeletal|sockets?)\b/,
  /draft|breeze|whistl|wind (goes|blows|through)/,
  /ghost|haunt|spook/,
];
const TURN = /zero percent|0 percent|that'?s a\b|i can see|\bis a\b|\bare a\b|looks? like|more \w+ than/;
const FOOD = /\b(eat|eating|eaten|diet|protein|chicken|rice|calorie\w*|cake|snack\w*|meal|hungry|pizza|burger|salad|sandwich\w*|lunch|dinner|breakfast|carbs?|keto|vegan|sugar|dessert)\b/;
const PRAISE = /\b(nice|bulk|shoulders?|pump\w*|biceps?|massive|huge|beast|mountain|strong|great|big|wow)\b/;
const CALL = /^(nice|look(ing)?|that'?s|what an?|big|huge|massive|yeah|whoa|come on|your|those|these|damn|zero|abs)\b/;
const CALL_SHAPE = /\b(your|those|these) [^!?.]+ (is|are) (a|an|the)\b/;
const BODY_PART = /\b(arms?|biceps?|chest|back|lats?|wings|abs|thighs?|legs?|shoulders?|quads?|triceps?|calves|glutes|traps|pecs|core)\b/;

const LINES = {
  food: "Food? The skeleton has no stomach for it.",
  high: "Pure x-ray. I could read the wall behind you.",
  mid: "Rattled, hollow and proud. The hall approves.",
  low: "A fair roast. The skeleton stood a little taller.",
  praise: "Praise is fine. The roast is the sport.",
  none: "Nothing to roast here. The skeleton shrugs, bones and all.",
} as const;

/** The words of a shout, lower case with accents removed, punctuation kept apart as spaces. */
const plain = (text: string): string =>
  text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9' -]+/g, " ").replace(/\s+/g, " ").trim();

export function houseJudge(text: string, poseId: string): Judgement {
  const t = plain(text);
  const raw = text.toLowerCase();
  const ideas = IDEAS.filter((re) => re.test(t)).length;
  const food = FOOD.test(t);

  let bite = ideas === 0 ? (PRAISE.test(t) ? 3 : 0) : ideas === 1 ? 18 : ideas === 2 ? 28 : 36;
  if (ideas > 0 && TURN.test(t)) bite += 9;
  if (food) bite = Math.min(bite, 12);

  const words = t === "" ? 0 : t.split(" ").length;
  let form = 0;
  if (CALL.test(t) || CALL_SHAPE.test(t)) form += 6;
  if (/[!]/.test(raw)) form += 5;
  if (words >= 2 && words <= 12) form += 4;

  const keywords = poseById(poseId)?.keywords ?? POSES[0]!.keywords;
  const words2 = ` ${t} `;
  const poseHit = keywords.some((k) => words2.includes(` ${k} `) || words2.includes(` ${k}s `));
  const fit = poseHit ? 10 : BODY_PART.test(t) ? 5 : ideas > 0 ? 3 : 0;

  const comment = food ? LINES.food : bite >= 36 ? LINES.high : bite >= 28 ? LINES.mid : bite >= 18 ? LINES.low : bite > 0 ? LINES.praise : LINES.none;
  return {
    moderation: "ok",
    bite: Math.min(MAX.bite, bite),
    form: Math.min(MAX.form, form),
    fit: Math.min(MAX.fit, fit),
    comment,
  };
}

/** A line to use when the model's comment is empty or fails the word list. */
export function houseComment(bite: number): string {
  return bite >= 36 ? LINES.high : bite >= 28 ? LINES.mid : bite >= 18 ? LINES.low : bite > 0 ? LINES.praise : LINES.none;
}
