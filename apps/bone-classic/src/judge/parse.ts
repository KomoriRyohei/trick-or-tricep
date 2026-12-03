import { clampInt, MAX } from "../shared/score.ts";

/** What the judge says about a shout, always inside the caps. */
export interface Judgement {
  moderation: "ok" | "blocked";
  bite: number;
  form: number;
  fit: number;
  /** One line, at most 120 characters, control characters removed. May be empty (the caller then picks a house line). */
  comment: string;
}

export const MAX_COMMENT = 120;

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
  if ("moderation" in o) return o;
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
  if (r.moderation === "blocked") return { moderation: "blocked", bite: 0, form: 0, fit: 0, comment: "" };
  if (r.moderation !== "ok") return null;
  const bite = clampInt(r.bite, MAX.bite);
  const form = clampInt(r.form, MAX.form);
  const fit = clampInt(r.fit, MAX.fit);
  if (bite === null || form === null || fit === null) return null;
  return { moderation: "ok", bite, form, fit, comment };
}
