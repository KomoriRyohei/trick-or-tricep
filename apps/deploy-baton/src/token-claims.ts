/**
 * The claims of a caller token, read WITHOUT any secret and WITHOUT checking the signature. No import, so the CLI works on a
 * machine that has only Node (no install of the workspace). It is used to learn the caller's name from the token the caller was
 * given; the server verifies the token. The kit's `inspectToken` reads the same format, and a test checks that they agree.
 *
 * The format is `obk_v1.<base64url JSON claims>.<64 hex>` (packages/kit/src/auth/token.ts).
 */

export interface TokenClaims {
  team: string;
  name: string;
  kind: "person" | "ci" | "agent";
  scope?: string[];
  expiresAt?: number;
}

const SHAPE = /^obk_v1\.([A-Za-z0-9_-]+)\.[0-9a-f]{64}$/;

/** The claims, or `null` for anything that is not shaped like a v1 token. Never throws. */
export function claimsOf(token: unknown): TokenClaims | null {
  if (typeof token !== "string" || token.length > 2048) return null;
  const m = SHAPE.exec(token);
  if (!m) return null;
  try {
    const b64 = m[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const v: unknown = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    if (typeof o.team !== "string" || typeof o.name !== "string") return null;
    if (o.kind !== "person" && o.kind !== "ci" && o.kind !== "agent") return null;
    const claims: TokenClaims = { team: o.team, name: o.name, kind: o.kind };
    if (Array.isArray(o.scope) && o.scope.every((p) => typeof p === "string")) claims.scope = o.scope as string[];
    if (typeof o.expiresAt === "number") claims.expiresAt = o.expiresAt;
    return claims;
  } catch {
    return null;
  }
}
