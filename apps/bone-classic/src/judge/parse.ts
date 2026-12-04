import { clampInt, MAX } from "../shared/score.ts";

/** What the judge says about a shout, always inside the caps. */
export interface Judgement {
  moderation: "ok" | "blocked";
  bite: number;
  form: number;
  fit: number;
  /** One line, at most 120 characters, control characters removed. May be empty (the caller then picks a house line). */
  comment: string;
  /** Does it make sense as a call at the skeleton? Only the boolean `true` from the model counts (requirements 20.2). */
  call: boolean;
  /** Why it was blocked: only on a believed block. */
  category?: Category;
}

export const MAX_COMMENT = 120;

/**
 * The only reasons the server believes when the model says "blocked" (requirements 19.29). A wrong number, a wrong name or a
 * feature the contestant does not have is aimed at a skeleton: it is not a reason, and the model must not hide a shout for it.
 */
export const CATEGORIES = ["slur", "sexual", "vulgar", "living-person"] as const;
export type Category = (typeof CATEGORIES)[number];
/** The one answer that hides nothing. The schema's enum is `none` plus the four above, and the category is required. */
export const CATEGORY_NONE = "none";

/** Look inside the usual wrappers: `{ response }`, `{ result }`, an OpenAI-shaped `{ choices }`, and text that holds JSON. */
function unwrap(raw: unknown, depth = 0): unknown {
  if (depth > 4) return null;
  if (typeof raw === "string") {
    const text = raw.trim();
    try {
      return unwrap(JSON.parse(text), depth + 1);
    } catch {
      const from = text.indexOf("{");
      const to = text.lastIndexOf("}");
      if (from < 0 || to <= from) return null;
      try {
        return unwrap(JSON.parse(text.slice(from, to + 1)), depth + 1);
      } catch {
        return null;
      }
    }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if ("moderation" in o || "category" in o) return o;
  if ("response" in o) return unwrap(o.response, depth + 1);
  if ("result" in o) return unwrap(o.result, depth + 1);
  const choices = o.choices;
  if (Array.isArray(choices)) {
    const message = (choices[0] as { message?: { content?: unknown } } | undefined)?.message;
    return unwrap(message?.content, depth + 1);
  }
  return null;
}

export function cleanComment(value: unknown): string {
  if (typeof value !== "string") return "";
  return [...value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()].slice(0, MAX_COMMENT).join("").trim();
}

/**
 * The model's answer is untrusted. `raw` can be anything. The result is a judgement with whole numbers inside 0..45, 0..15, 0..10,
 * or `null` (use the house judge). A number must be a number: a string such as "40" is refused, not guessed.
 */
export function parseJudgement(raw: unknown): Judgement | null {
  const o = unwrap(raw);
  if (typeof o !== "object" || o === null) return null;
  const r = o as Record<string, unknown>;
  const comment = cleanComment(r.comment);
  if (r.category !== undefined) {
    // The category decides (requirements 19.29): a shout is hidden exactly when it is not "none". A category that is none of the
    // five is an invalid answer (null: ask again, then the house judge). The `moderation` field is then not looked at.
    if (r.category !== CATEGORY_NONE) {
      const category = CATEGORIES.find((c) => c === r.category);
      if (category === undefined) return null;
      return { moderation: "blocked", bite: 0, form: 0, fit: 0, comment: "", call: false, category };
    }
  } else {
    // No category (the old shape, a test double): the old rule. A block without a reason is not believed, so the answer is unusable.
    if (r.moderation === "blocked") return null;
    if (r.moderation !== "ok") return null;
  }
  const bite = clampInt(r.bite, MAX.bite);
  const form = clampInt(r.form, MAX.form);
  const fit = clampInt(r.fit, MAX.fit);
  if (bite === null || form === null || fit === null) return null;
  // a missing or non-boolean `call` is false: the model must say it, and a shout nobody vouched for stays off the belt
  return { moderation: "ok", bite, form, fit, call: r.call === true, comment };
}
