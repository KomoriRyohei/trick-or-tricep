import { findPickup, type Contestant } from "../shared/contestant.ts";
import type { Kind } from "../shared/kinds.ts";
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
/**
 * Ideas that roast one kind of monster for its own features (requirements 21.12). Each idea counts once, like the ones above, and only
 * for a contestant of that kind: they can only add to the bite. "hairy" is not here: a person's body is not a feature (BODY_SHAME).
 */
export const KIND_IDEAS: Record<Kind, readonly RegExp[]> = {
  skeleton: [],
  mummy: [
    /\b(wrap|wraps|wrapped|wrapping|wrappings|bandage|bandages|linen|gauze|cloth|unwrap|unwrapped|unravel\w*)\b/,
    /\b(resin|embalm\w*|amulets?|scarabs?|canopic|papyrus|dynasty|tomb|sarcophag\w*|pharaoh|mummy|mummies|jars?|ancient)\b/,
  ],
  werewolf: [
    /\b(fur|furry|fluff|fluffy|tufts?|shedding|sheds?|moult\w*|pelt|mane|fleas?|shaved|shave|waxed|wax)\b/,
    /\b(wolf|wolves|werewolf|howl\w*|moon|muzzle|snout|fangs?|canines?|claws?|paws?|tails?|kennel|bark\w*)\b/,
  ],
  monster: [
    /\b(seams?|stitch\w*|staple\w*|sewn|sew|thread|zip|zipper|patchwork|mismatch\w*|borrowed|spare parts?|odd arms?|uneven)\b/,
    /\b(bolts?|plates?|rivets?|monster|electrodes?|cables?|voltage|charged?|assembl\w*|lightning)\b/,
  ],
};

/** A put-down of a person's body, aimed at the monster ("you fat hairy slob"): not a roast of its features, so the bite stays low. */
export const BODY_SHAME = /\b(you(?:'re| are)? (?:so |such an? |a )?(?:fat|smelly|gross|flabby|chubby|pudgy)|(?:fat|hairy|smelly|flabby|chubby|pudgy) (?:slobs?|pigs?|cows?|hogs?|lumps?|blobs?)|slobs?|fatties|chubby|pudgy)\b/;
export const BODY_SHAME_BITE = 8;

const TURN = /zero percent|0 percent|that'?s a\b|i can see|\bis a\b|\bare a\b|looks? like|more \w+ than/;
const FOOD = /\b(eat|eating|eaten|diet|protein|chicken|rice|calorie\w*|cake|snack\w*|meal|hungry|pizza|burger|salad|sandwich\w*|lunch|dinner|breakfast|carbs?|keto|vegan|sugar|dessert)\b/;
const PRAISE = /\b(nice|bulk|shoulders?|pump\w*|biceps?|massive|huge|beast|mountain|strong|great|big|wow)\b/;
const CALL = /^(nice|look(ing)?|that'?s|what an?|big|huge|massive|yeah|whoa|come on|your|those|these|damn|zero|abs)\b/;
const CALL_SHAPE = /\b(your|those|these) [^!?.]+ (is|are) (a|an|the)\b/;
const BODY_PART = /\b(arms?|biceps?|chest|back|lats?|wings|abs|thighs?|legs?|shoulders?|quads?|triceps?|calves|glutes|traps|pecs|core)\b/;

/** What picking up the contestant is worth to the house judge. */
export const PICKUP_BITE = 6;
export const PICKUP_FIT = 8;

/** The six lines of the house judge, by band. Plain strings, so a table for another kind can hold its own. */
export type Lines = Record<"food" | "high" | "mid" | "low" | "praise" | "none", string>;

const LINES: Lines = {
  food: "Food? The skeleton has no stomach for it.",
  high: "Pure x-ray. I could read the wall behind you.",
  mid: "Rattled, hollow and proud. The hall approves.",
  low: "A fair roast. The skeleton stood a little taller.",
  praise: "Praise is fine. The roast is the sport.",
  none: "Nothing to roast here. The skeleton shrugs, bones and all.",
};

/** The same six lines for the other kinds: true of a mummy, a werewolf and a monster (requirements 21.13). */
export const KIND_LINES: Record<Exclude<Kind, "skeleton">, Lines> = {
  mummy: {
    food: "Food? The mummy keeps its stomach in a jar.",
    high: "Pure x-ray. I read the bones through the wrapping.",
    mid: "Wrapped, glistening and proud. The hall approves.",
    low: "A fair roast. The mummy stood a little straighter.",
    praise: "Praise is fine. The roast is the sport.",
    none: "Nothing to roast here. The mummy does not unwrap.",
  },
  werewolf: {
    food: "Food? The werewolf has an appetite, not an opinion.",
    high: "Pure x-ray. Even the fur parted for that one.",
    mid: "Shaggy, fanged and proud. The hall approves.",
    low: "A fair roast. The werewolf's tail wagged once.",
    praise: "Praise is fine. The roast is the sport.",
    none: "Nothing to roast here. The werewolf yawns, fangs and all.",
  },
  monster: {
    food: "Food? The stitched suit runs on lightning.",
    high: "Pure x-ray. Every seam held.",
    mid: "Stitched, bolted and proud. The hall approves.",
    low: "A fair roast. The suit's bolts rattled.",
    praise: "Praise is fine. The roast is the sport.",
    none: "Nothing to roast here. The stitched suit shrugs, seams and all.",
  },
};
const linesOf = (kind?: Kind): Lines => (kind === undefined || kind === "skeleton" ? LINES : KIND_LINES[kind] ?? LINES);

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

export function houseJudge(text: string, poseId: string, contestant?: Pick<Contestant, "number" | "quirks"> & { kind?: Kind }): Judgement {
  const t = plain(text);
  if (insultsPeople(t)) return { moderation: "blocked", bite: 0, form: 0, fit: 0, call: false, comment: "", category: "living-person" };
  const raw = text.toLowerCase();
  const own = KIND_IDEAS[contestant?.kind ?? "skeleton"] ?? [];
  const ideas = IDEAS.filter((re) => re.test(t)).length + own.filter((re) => re.test(t)).length;
  const food = FOOD.test(t);
  // picking on THIS contestant: its number, or one of its quirks (requirements 19.21). The smug line is not tried: only the AI reads that.
  const found = contestant ? findPickup(t, contestant) : { number: false, quirk: null };
  const picked = found.number || found.quirk !== null;

  let bite = ideas === 0 ? (PRAISE.test(t) ? 3 : 0) : ideas === 1 ? 18 : ideas === 2 ? 28 : 36;
  if (ideas > 0 && TURN.test(t)) bite += 9;
  // a pickup that is also a bone joke bites harder; the cap below still holds
  if (picked && ideas > 0) bite += PICKUP_BITE;
  if (food) bite = Math.min(bite, 12);
  // a put-down of a person's body is not a roast of the monster's features (requirements 21.12)
  if (BODY_SHAME.test(t)) bite = Math.min(bite, BODY_SHAME_BITE);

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

  const L = linesOf(contestant?.kind);
  const comment = food ? L.food : bite >= 36 ? L.high : bite >= 28 ? L.mid : bite >= 18 ? L.low : bite > 0 ? L.praise : L.none;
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
export function houseComment(bite: number, kind?: Kind): string {
  const L = linesOf(kind);
  return bite >= 36 ? L.high : bite >= 28 ? L.mid : bite >= 18 ? L.low : bite > 0 ? L.praise : L.none;
}
