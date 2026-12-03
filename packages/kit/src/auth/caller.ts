/**
 * Who is calling: the claims of a caller token, and the helpers that keep one team's batons apart from another's.
 * No import and no I/O. See .kiro/specs/kit-callers.
 */

export const CALLER_KINDS = ["person", "ci", "agent"] as const;
export type CallerKind = (typeof CALLER_KINDS)[number];

export interface Caller {
  team: string;
  name: string;
  kind: CallerKind;
  /** Only when the token has one: the caller may touch only token ids that start with one of these. */
  scope?: string[];
  /** Only when the token has one: epoch milliseconds. At and after this time the token no longer verifies. */
  expiresAt?: number;
}

// A team never contains "/": the first "/" of a scoped id is always the end of its team (team isolation).
const TEAM = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const SCOPE_PREFIX = /^[A-Za-z0-9._:/-]{1,200}$/;
export const MAX_SCOPES = 16;

export const isTeam = (v: unknown): v is string => typeof v === "string" && TEAM.test(v);
export const isCallerName = (v: unknown): v is string => typeof v === "string" && NAME.test(v);
export const isCallerKind = (v: unknown): v is CallerKind => typeof v === "string" && (CALLER_KINDS as readonly string[]).includes(v);
export const isExpiry = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const isScope = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length >= 1 && v.length <= MAX_SCOPES && v.every((p) => typeof p === "string" && SCOPE_PREFIX.test(p));

/** The participant id the kit stores for a caller: `team/name`. Throws a TypeError for a team or name that is not valid. */
export function participantOf(caller: { team: string; name: string }): string {
  if (!isTeam(caller.team)) throw new TypeError("participantOf: not a team");
  if (!isCallerName(caller.name)) throw new TypeError("participantOf: not a name");
  return `${caller.team}/${caller.name}`;
}

/** A token id inside a team's namespace: `team/tokenId`. Throws a TypeError for a team that is not valid or an empty id. */
export function scopedTokenId(team: string, tokenId: string): string {
  if (!isTeam(team)) throw new TypeError("scopedTokenId: not a team");
  if (typeof tokenId !== "string" || tokenId.length === 0) throw new TypeError("scopedTokenId: empty token id");
  return `${team}/${tokenId}`;
}

/** The inverse of `scopedTokenId`. `null` for anything that is not a scoped id. */
export function splitScopedTokenId(id: string): { team: string; tokenId: string } | null {
  if (typeof id !== "string") return null;
  const at = id.indexOf("/");
  if (at < 1) return null;
  const team = id.slice(0, at);
  const tokenId = id.slice(at + 1);
  return isTeam(team) && tokenId.length > 0 ? { team, tokenId } : null;
}

/** True when the caller has no scope, or the token id starts with one of the scope's prefixes. The app calls this; the kit does not enforce it. */
export function mayTouch(caller: { scope?: readonly string[] | undefined }, tokenId: string): boolean {
  if (caller.scope === undefined) return true;
  return caller.scope.some((prefix) => tokenId.startsWith(prefix));
}
