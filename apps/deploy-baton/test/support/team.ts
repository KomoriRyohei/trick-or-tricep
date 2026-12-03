import { createCallerAuth, type CallerKind } from "@one-baton/kit";
import { handleBaton, type ApiReply, type ApiRequest, type LogEntry } from "../../src/api.ts";
import { createBaton } from "../../src/baton.ts";
import { memoryKindBook } from "../../src/kinds.ts";

export const T0 = 1_700_000_000_000;
export const SECRET = "test-secret-0123456789abcdef";
export const enc = encodeURIComponent;

/**
 * The shared request logic (`handleBaton`) in one process, with a clock the test sets, optionally with team tokens on.
 * `ask(method, path, body?, authorization?)`: `authorization` is the whole header value (`bearer(token)`), or left out for no header.
 */
export function makeApi(options: { secrets?: string[]; holdMs?: number } = {}) {
  const clock = { now: T0 };
  const logs: LogEntry[] = [];
  const baton = createBaton({ now: () => clock.now, ...(options.holdMs === undefined ? {} : { holdMs: options.holdMs }) });
  const verifier = createCallerAuth({ secrets: options.secrets ?? [SECRET], now: () => clock.now });
  const kinds = memoryKindBook();
  const on = options.secrets !== undefined;

  async function ask(method: string, path: string, body?: unknown, authorization?: string): Promise<ApiReply> {
    const [p, q = ""] = path.split("?");
    const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
    const request: ApiRequest = {
      method,
      path: p!,
      query: new URLSearchParams(q),
      body: async () => text,
      ...(authorization === undefined ? {} : { authorization }),
    };
    return handleBaton(baton, (e) => logs.push(e), request, on ? { auth: verifier, kinds } : {});
  }

  /** A token of the team, made with the test's secret at the test's clock. */
  const issue = (team: string, name: string, kind: CallerKind = "person", extra: { expiresAt?: number; scope?: string[] } = {}): string =>
    verifier.issue({ team, name, kind, ...extra });

  return { clock, logs, baton, ask, issue };
}

export const bearer = (token: string): string => `Bearer ${token}`;

export interface Step {
  op: "take" | "pass" | "release" | "check" | "status";
  id: string;
  as: string;
  to: string;
  key: string;
  fence: number;
}

/** A step as (method, path, body). */
export function request(s: Step): [string, string, unknown] {
  switch (s.op) {
    case "take":
      return ["POST", "/api/take", { token: s.id, as: s.as, key: s.key }];
    case "pass":
      return ["POST", "/api/pass", { token: s.id, as: s.as, to: s.to, key: s.key }];
    case "release":
      return ["POST", "/api/pass", { token: s.id, as: s.as, key: s.key }];
    case "check":
      return ["GET", `/api/check?token=${enc(s.id)}&as=${enc(s.as)}&fence=${s.fence}`, undefined];
    case "status":
      return ["GET", `/api/status?token=${enc(s.id)}`, undefined];
  }
}

/** Every caller name an answer carries: the holder, the queue, who it was handed to, and the names the board labels. */
export function namesIn(body: unknown): string[] {
  if (typeof body !== "object" || body === null) return [];
  const b = body as Record<string, unknown>;
  const out: string[] = [];
  for (const key of ["holder", "to"]) if (typeof b[key] === "string") out.push(b[key] as string);
  if (Array.isArray(b.queue)) for (const n of b.queue) if (typeof n === "string") out.push(n);
  if (typeof b.kinds === "object" && b.kinds !== null) out.push(...Object.keys(b.kinds));
  return out;
}
