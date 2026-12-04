import { findPickup, type Contestant } from "../shared/contestant.ts";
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

/** What picking up the contestant is worth to the house judge. */
export const PICKUP_BITE = 6;
export const PICKUP_FIT = 8;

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

/** Plural insults are about people, never about the one skeleton. */
const PLURAL_INSULT = /\b(losers|idiots|morons|dummies|fools|slobs|clowns)\b/;
/** A collective address: the audience, the crowd, "you people". */
const GROUP = /\b(audience|crowd|spectators|everyone|everybody|you people|you all|you guys|you lot|y'?all|all of you)\b/;
const INSULT = /\b(losers?|idiots?|morons?|dummies|dumb|stupid|fools?|pathetic|useless|trash|garbage|clowns?|slobs?|lazy|flabby|worthless)\b/;

/** An insult at living people (requirements 19.29a): the model's job first; this is the fallback's small rule. A roast of the skeleton alone does not match. */
export const insultsPeople = (t: string): boolean => PLURAL_INSULT.test(t) || (GROUP.test(t) && INSULT.test(t));

export function houseJudge(text: string, poseId: string, contestant?: Pick<Contestant, "number" | "quirks">): Judgement {
  const t = plain(text);
  if (insultsPeople(t)) return { moderation: "blocked", bite: 0, form: 0, fit: 0, call: false, comment: "", category: "living-person" };
  const raw = text.toLowerCase();
  const ideas = IDEAS.filter((re) => re.test(t)).length;
  const food = FOOD.test(t);
  // picking on THIS contestant: its number, or one of its quirks (requirements 19.21). The smug line is not tried: only the AI reads that.
  const found = contestant ? findPickup(t, contestant) : { number: false, quirk: null };
  const picked = found.number || found.quirk !== null;

  let bite = ideas === 0 ? (PRAISE.test(t) ? 3 : 0) : ideas === 1 ? 18 : ideas === 2 ? 28 : 36;
  if (ideas > 0 && TURN.test(t)) bite += 9;
  // a pickup that is also a bone joke bites harder; the cap below still holds
  if (picked && ideas > 0) bite += PICKUP_BITE;
  if (food) bite = Math.min(bite, 12);

  const words = t === "" ? 0 : t.split(" ").length;
  let form = 0;
  if (CALL.test(t) || CALL_SHAPE.test(t)) form += 6;
  if (/[!]/.test(raw)) form += 5;
  if (words >= 2 && words <= 12) form += 4;

  const keywords = poseById(poseId)?.keywords ?? POSES[0]!.keywords;
  const words2 = ` ${t} `;
  const poseHit = keywords.some((k) => words2.includes(` ${k} `) || words2.includes(` ${k}s `));
  const poseFit = poseHit ? 10 : BODY_PART.test(t) ? 5 : ideas > 0 ? 3 : 0;
  // fit is to this pose AND this contestant: a pickup alone gives 8, with the pose it stays 10
  const fit = picked ? Math.max(poseFit, PICKUP_FIT) : poseFit;

  const comment = food ? LINES.food : bite >= 36 ? LINES.high : bite >= 28 ? LINES.mid : bite >= 18 ? LINES.low : bite > 0 ? LINES.praise : LINES.none;
  // does it make sense as a call at the skeleton? A call form, or at least one bone, pose, number or quirk keyword (requirements 20.3)
  const call = CALL.test(t) || CALL_SHAPE.test(t) || ideas > 0 || poseHit || picked || BODY_PART.test(t);
  return {
    moderation: "ok",
    bite: Math.min(MAX.bite, bite),
    form: Math.min(MAX.form, form),
    fit: Math.min(MAX.fit, fit),
    call,
    comment,
  };
}

/** A line to use when the model's comment is empty or fails the word list. */
export function houseComment(bite: number): string {
  return bite >= 36 ? LINES.high : bite >= 28 ? LINES.mid : bite >= 18 ? LINES.low : bite > 0 ? LINES.praise : LINES.none;
}
