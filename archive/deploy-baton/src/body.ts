/** The shapes of a request body and the one parser for them. No import, so the gate and the request logic share it. */

export const SHAPES = {
  take: ["as", "key", "token"],
  pass: ["as", "key", "to", "token"],
  /** A pass without `to`: the holder lets go, to the head of the queue if there is one. */
  release: ["as", "key", "token"],
} as const;

/** An object with exactly these keys, all strings. Anything else is `null`. */
export function parseBody(text: string | null, keys: readonly string[]): Record<string, string> | null {
  if (text === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const got = Object.keys(v).sort();
  if (got.length !== keys.length || got.some((k, i) => k !== keys[i])) return null;
  const o = v as Record<string, unknown>;
  for (const k of keys) if (typeof o[k] !== "string") return null;
  return o as Record<string, string>;
}

/** The body of `take` or `pass` as `planBaton` reads it, or `null` when `planBaton` would refuse it as `bad-request`. */
export function parseWriteBody(command: "take" | "pass", text: string | null): Record<string, string> | null {
  return command === "take" ? parseBody(text, SHAPES.take) : (parseBody(text, SHAPES.pass) ?? parseBody(text, SHAPES.release));
}
