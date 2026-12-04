/**
 * The gate in front of the request logic (Requirements 19 and 20). With auth configured it turns a request that carries a team
 * token into the same request in that team's namespace, with the caller attached, or into a 401 or 403. A request without a token
 * is the open playground and goes through as it is. The core (`baton.ts`) never sees a token.
 *
 * No secret is read here: `auth` is anything with `verify(token)`, such as the kit's `createCallerAuth(...)`.
 */
import { mayTouch, scopedTokenId } from "@one-baton/kit";
import type { ApiReply, ApiRequest } from "./api.ts";
import { parseWriteBody } from "./body.ts";
import type { Kind } from "./kinds.ts";
import { normalizeName, validToken } from "./names.ts";

/** The open namespace of the public site. Nobody can be issued a token for it. */
export const PLAYGROUND = "playground";

/** Who a verified request is from. The name is already normalised: it is what the core stores. */
export interface GateCaller {
  team: string;
  name: string;
  kind: Kind;
}

export interface CallerVerifier {
  verify(token: string): { ok: true; caller: { team: string; name: string; kind: Kind; scope?: readonly string[] | undefined } } | { ok: false; reason: string };
}

/** `BATON_AUTH_SECRETS` (comma-separated, as the kit's `parseSecretList` reads it) from an environment or a Worker's bindings. */
export function readAuthSecrets(env: { BATON_AUTH_SECRETS?: string | undefined }): string[] {
  const text = env.BATON_AUTH_SECRETS;
  return typeof text === "string" ? text.split(",").map((s) => s.trim()).filter((s) => s.length > 0) : [];
}

export type GateResult = { reply: ApiReply } | { req: ApiRequest };

const refuse = (status: number, error: string, reason: string): GateResult => ({ reply: { status, body: { error, reason } } });

function routeOf(req: ApiRequest): "status" | "check" | "take" | "pass" | null {
  if (req.method === "GET" && req.path === "/api/status") return "status";
  if (req.method === "GET" && req.path === "/api/check") return "check";
  if (req.method === "POST" && req.path === "/api/take") return "take";
  if (req.method === "POST" && req.path === "/api/pass") return "pass";
  return null;
}

export async function gate(req: ApiRequest, auth: CallerVerifier | undefined): Promise<GateResult> {
  if (!auth) return { req };
  const route = routeOf(req);
  if (!route) return { req };

  // A POST body can be read once. Read it here and give it back to whoever comes next.
  const write = route === "take" || route === "pass";
  const text = write ? await req.body() : null;
  const body = write ? parseWriteBody(route, text) : null;
  const replay: ApiRequest = write ? { ...req, body: async () => text } : req;
  const rawToken: string | undefined = write ? body?.token : (req.query.get("token") ?? "");

  // No Authorization header: the playground, as before, except that its token ids may not contain "/" (Requirement 20.3).
  if (req.authorization === undefined || req.authorization === null) {
    if (rawToken !== undefined && rawToken.includes("/")) return { reply: { status: 400, body: { error: "bad-input" } } };
    return { req: replay };
  }

  // A header: a team, or a refusal. A bad token is never read as no token.
  const m = /^Bearer +(\S+)$/i.exec(req.authorization);
  if (!m) return refuse(401, "unauthorized", "malformed-header");
  const verified = auth.verify(m[1]!);
  if (!verified.ok) return refuse(401, "unauthorized", verified.reason);
  const { team, kind } = verified.caller;
  const name = normalizeName(verified.caller.name);
  if (team === PLAYGROUND) return refuse(401, "unauthorized", "reserved-team");
  if (!name) return refuse(401, "unauthorized", "bad-name");
  const caller: GateCaller = { team, name, kind };

  // Not a token id, or a body the request logic will refuse: let it give its usual refusal, before any store is touched.
  if (rawToken === undefined || !validToken(rawToken)) return { req: { ...replay, caller } };

  if (!mayTouch(verified.caller, rawToken)) return refuse(403, "forbidden", "out-of-scope");

  if (route !== "status") {
    const as = write ? (body?.as ?? "") : (req.query.get("as") ?? "");
    if (normalizeName(as) !== name) return refuse(403, "as-mismatch", `the token is for ${name}, the request says ${JSON.stringify(as).slice(0, 80)}`);
  }

  const scoped = scopedTokenId(team, rawToken);
  if (!validToken(scoped)) return { reply: { status: 400, body: { error: "bad-input" } } };

  if (write) {
    const rewritten = JSON.stringify({ ...body, token: scoped, as: name });
    return { req: { ...req, body: async () => rewritten, caller } };
  }
  const query = new URLSearchParams(req.query);
  query.set("token", scoped);
  if (route === "check") query.set("as", name);
  return { req: { ...req, query, caller } };
}
