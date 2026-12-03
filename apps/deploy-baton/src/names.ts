/**
 * Names and ids, with no import at all, so that the CLI runs on a machine that has only Node
 * (no install of the workspace).
 */

/** `@Bob` is `bob`. Returns null for anything that is not a name. */
export function normalizeName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/^@/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9._:-]{0,63}$/.test(s) ? s : null;
}

export const validToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:/-]{1,200}$/.test(v);
export const validKey = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:/=-]{1,200}$/.test(v);
