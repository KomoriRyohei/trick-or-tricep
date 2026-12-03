import { createHmac, timingSafeEqual } from "node:crypto";
import { isCallerKind, isCallerName, isExpiry, isScope, isTeam, type Caller, type CallerKind } from "./caller.ts";

/** Every token starts with this, so that a leaked one can be found by searching for it. */
export const TOKEN_PREFIX = "obk_";
const VERSION = "v1";
export const MIN_SECRET_LENGTH = 16;
export const MAX_TOKEN_LENGTH = 2048;

export type VerifyFailure = "malformed" | "unsupported-version" | "bad-signature" | "expired";
export type VerifyResult = { ok: true; caller: Caller } | { ok: false; reason: VerifyFailure };
export type InspectResult = { ok: true; claims: Caller } | { ok: false; reason: "malformed" | "unsupported-version" };

export interface IssueInput {
  team: string;
  name: string;
  kind: CallerKind;
  expiresAt?: number;
  scope?: string[];
}

export interface CallerAuthOptions {
  /** The first signs; all verify. Each at least 16 characters. */
  secrets: readonly string[];
  /** The clock, in milliseconds. Default `Date.now`. */
  now?: () => number;
}

export interface CallerAuth {
  /** Throws a TypeError for claims that are not valid. */
  issue(input: IssueInput): string;
  /** Never throws. Stateless. */
  verify(token: unknown): VerifyResult;
}

/** A comma-separated list (an environment variable, a Worker secret) as a list of secrets. */
export function parseSecretList(text: string | null | undefined): string[] {
  if (typeof text !== "string") return [];
  return text.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
}

const b64url = (text: string): string => btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (text: string): string => atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));

const mac = (secret: string, signed: string): string => createHmac("sha256", secret).update(signed).digest("hex");
const encoder = new TextEncoder();
/** Both are 64 ASCII characters when they come from `split`, so the lengths are equal; the length test only protects against misuse. */
const sameMac = (a: string, b: string): boolean => {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const SHAPE = /^obk_([A-Za-z0-9]+)\.([A-Za-z0-9_-]+)\.([0-9a-f]{64})$/;

interface Parts {
  signed: string;
  claims: string;
  mac: string;
}

function split(token: unknown): Parts | "malformed" | "unsupported-version" {
  if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return "malformed";
  const m = SHAPE.exec(token);
  if (!m) return "malformed";
  if (m[1] !== VERSION) return "unsupported-version";
  return { signed: `${TOKEN_PREFIX}${m[1]}.${m[2]}`, claims: m[2]!, mac: m[3]! };
}

const KEYS = new Set(["team", "name", "kind", "expiresAt", "scope"]);

/** The claims, checked field by field, or `null`. Never throws. */
function decodeClaims(text: string): Caller | null {
  try {
    const v: unknown = JSON.parse(fromB64url(text));
    if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    if (Object.keys(o).some((k) => !KEYS.has(k))) return null;
    if (!isTeam(o.team) || !isCallerName(o.name) || !isCallerKind(o.kind)) return null;
    if (o.expiresAt !== undefined && !isExpiry(o.expiresAt)) return null;
    if (o.scope !== undefined && !isScope(o.scope)) return null;
    return {
      team: o.team,
      name: o.name,
      kind: o.kind,
      ...(o.scope === undefined ? {} : { scope: [...(o.scope as string[])] }),
      ...(o.expiresAt === undefined ? {} : { expiresAt: o.expiresAt as number }),
    };
  } catch {
    return null;
  }
}

/**
 * Read the claims of a token WITHOUT any secret and WITHOUT checking the signature. The result is not authenticated:
 * anyone can write a string that inspects as any caller. For showing a token to its owner, never for deciding anything.
 */
export function inspectToken(token: unknown): InspectResult {
  const parts = split(token);
  if (typeof parts === "string") return { ok: false, reason: parts };
  const claims = decodeClaims(parts.claims);
  return claims ? { ok: true, claims } : { ok: false, reason: "malformed" };
}

export function createCallerAuth(options: CallerAuthOptions): CallerAuth {
  const secrets = [...options.secrets];
  if (secrets.length === 0) throw new TypeError("createCallerAuth: at least one secret is needed");
  for (const s of secrets) {
    if (typeof s !== "string" || s.length < MIN_SECRET_LENGTH) throw new TypeError(`createCallerAuth: every secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const now = options.now ?? Date.now;

  return {
    issue(input) {
      if (!isTeam(input.team)) throw new TypeError("issue: team must be 1 to 32 characters of a-z 0-9 _ -, starting with a letter or digit");
      if (!isCallerName(input.name)) throw new TypeError("issue: name must be 1 to 64 characters of letters, digits and . _ : -, starting with a letter or digit");
      if (!isCallerKind(input.kind)) throw new TypeError('issue: kind must be "person", "ci" or "agent"');
      if (input.expiresAt !== undefined && !isExpiry(input.expiresAt)) throw new TypeError("issue: expiresAt must be a whole number of milliseconds from 0 up");
      if (input.scope !== undefined && !isScope(input.scope)) throw new TypeError("issue: scope must be 1 to 16 prefixes of letters, digits and . _ : / -");
      // A fixed key order, so that the same claims always give the same string.
      const json = JSON.stringify({
        team: input.team,
        name: input.name,
        kind: input.kind,
        ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
        ...(input.scope === undefined ? {} : { scope: input.scope }),
      });
      const signed = `${TOKEN_PREFIX}${VERSION}.${b64url(json)}`;
      return `${signed}.${mac(secrets[0]!, signed)}`;
    },

    verify(token) {
      const parts = split(token);
      if (typeof parts === "string") return { ok: false, reason: parts };
      // Every secret is tried, with no early exit.
      let matched = false;
      for (const secret of secrets) if (sameMac(mac(secret, parts.signed), parts.mac)) matched = true;
      if (!matched) return { ok: false, reason: "bad-signature" };
      // The claims are read only after the signature has matched.
      const caller = decodeClaims(parts.claims);
      if (!caller) return { ok: false, reason: "malformed" };
      if (caller.expiresAt !== undefined && now() >= caller.expiresAt) return { ok: false, reason: "expired" };
      return { ok: true, caller };
    },
  };
}
