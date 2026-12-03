/**
 * Deploy Baton's request logic with no HTTP server in it: (method, path, query, body) in, (status, json) out.
 * The Node server (`server.ts`) and the edge Worker (`apps/edge`) both call it, so the two answer the same way.
 * Paths are the ones of the standalone server (`/api/take`); a host that mounts the app under a prefix removes the prefix first.
 */
import type { Baton } from "./baton.ts";
import { DEMO_TOKEN } from "./board.ts";
import { parseWriteBody } from "./body.ts";
import { gate, type CallerVerifier, type GateCaller } from "./gate.ts";
import type { KindBook } from "./kinds.ts";
import { validToken } from "./names.ts";

/** Every token that starts like this belongs to the server's simulated callers, never to a real one. */
export const DEMO_PREFIX = "demo:";

const DEMO_REASON = "demo:* targets are played by three simulated callers on the server; take deploy:web or a token of your own";

/** The answer to a take or pass on a demo token. Nothing is changed. */
const demoRefusal = (): ApiReply => ({ status: 403, body: { error: "demo-token", reason: DEMO_REASON } });

/** What a token that does not exist is answered: 404, or for the board (`board=1`) a 200 `free`. */
const absent = (board: boolean): ApiReply => (board ? { status: 200, body: { result: "free" } } : { status: 404, body: { error: "no-such-token" } });

/** A request body larger than this is refused (as `bad-request`). */
export const MAX_BODY_BYTES = 4096;

/** What a request leaves in the log. No address, no User-Agent, no key. */
export interface LogEntry {
  command: "take" | "pass" | "status" | "check";
  token?: string;
  as?: string;
  answer: string;
}

export type Log = (entry: LogEntry) => void;

export interface ApiRequest {
  method: string;
  /** The pathname without the query. */
  path: string;
  query: URLSearchParams;
  /** The body as text, or `null` if it is larger than `MAX_BODY_BYTES`. Only the routes that need a body call it. */
  body(): Promise<string | null>;
  /** The `Authorization` header as sent, or absent. Read only by the gate (`gate.ts`), and only when auth is configured. */
  authorization?: string | null;
  /** Set by the gate (or, on a Durable Object, from the Worker's internal header): who the verified request is from. */
  caller?: GateCaller;
}

export interface ApiReply {
  status: number;
  body: unknown;
}

type Answer = { result: string } | { error: string };

function httpStatus(a: Answer): number {
  // `lost` and `stale` are 409, so that a client that only tests for a 2xx is never told it holds what it does not hold.
  if ("result" in a) return a.result === "lost" || a.result === "stale" ? 409 : 200;
  switch (a.error) {
    case "no-such-token":
      return 404;
    case "bad-input":
    case "bad-request":
      return 400;
    default:
      return 409;
  }
}

/** A valid token id that starts with `demo:` and is not the one demo target: it never exists, and asking costs no object. */
const isOtherDemo = (token: string): boolean => validToken(token) && token.startsWith(DEMO_PREFIX) && token !== DEMO_TOKEN;

const label = (a: Answer): string => ("result" in a ? a.result : a.error);

function reply(a: Answer | { error: "not-found" | "internal" }): ApiReply {
  const status = "error" in a && a.error === "not-found" ? 404 : "error" in a && a.error === "internal" ? 500 : httpStatus(a);
  return { status, body: a };
}

/**
 * What a request needs: either an answer already (a body that is not the right shape, an unknown path), or the token it
 * is about and a function that answers it with a baton. The edge Worker uses the token to pick the Durable Object, and the
 * object then runs the same plan. A token that is not a valid token id is passed on as it is: the baton refuses it
 * before it touches any store.
 */
export type BatonPlan = { reply: ApiReply } | { token: string; run: (baton: Baton) => Promise<ApiReply> };

export async function planBaton(req: ApiRequest, log: Log, kinds?: KindBook): Promise<BatonPlan> {
  const { method, path, query } = req;
  const caller = req.caller;

  /** For a verified request only: say whose team it is and what kind the names on it are. Anything else is left exactly as it was. */
  const decorate = (token: string, r: ApiReply): ApiReply => {
    if (!caller || r.status !== 200 || typeof r.body !== "object" || r.body === null) return r;
    const b = r.body as Record<string, unknown>;
    if (b.result === "free") return { ...r, body: { ...b, team: caller.team, kinds: {} } };
    if (b.result !== "status") return r;
    const names = [b.holder, ...(Array.isArray(b.queue) ? b.queue : [])].filter((n): n is string => typeof n === "string");
    return { ...r, body: { ...b, team: caller.team, kinds: kinds ? kinds.kindsOf(token, names) : {} } };
  };
  const note = (token: string): void => {
    if (caller && kinds) kinds.note(token, caller.name, caller.kind);
  };
  if (method === "GET" && path === "/api/status") {
    const token = query.get("token") ?? "";
    // Only the board sends `board=1`: a token that does not exist is then a 200 `free`, so the browser logs no failed request.
    const board = query.get("board") === "1";
    if (isOtherDemo(token)) return { reply: absent(board) };
    return {
      token,
      run: async (baton) => {
        const answer = await baton.status(token);
        log({ command: "status", token, answer: label(answer) });
        if (board && "error" in answer && answer.error === "no-such-token") return decorate(token, absent(true));
        return decorate(token, reply(answer));
      },
    };
  }

  if (method === "GET" && path === "/api/check") {
    const token = query.get("token") ?? "";
    const as = query.get("as") ?? "";
    const raw = query.get("fence") ?? "";
    // Only digits count as a number here. Anything else reaches the core as NaN, which it refuses as bad-input.
    const fence = /^\d{1,15}$/.test(raw) ? Number(raw) : Number.NaN;
    if (isOtherDemo(token)) return { reply: absent(false) };
    return {
      token,
      run: async (baton) => {
        note(token);
        const answer = await baton.check(token, as, fence);
        log({ command: "check", token, as, answer: label(answer) });
        return reply(answer);
      },
    };
  }

  if (method === "POST" && (path === "/api/take" || path === "/api/pass")) {
    const command = path === "/api/take" ? "take" : "pass";
    const text = await req.body();
    const body: Record<string, string> | null = parseWriteBody(command, text);
    if (!body) {
      log({ command, answer: "bad-request" });
      return { reply: reply({ error: "bad-request" }) };
    }
    // The demo targets are played by the server. A real caller can neither take nor jam them.
    if (body.token!.startsWith(DEMO_PREFIX)) {
      log({ command, token: body.token!, as: body.as!, answer: "demo-token" });
      return { reply: demoRefusal() };
    }
    return {
      token: body.token!,
      run: async (baton) => {
        note(body.token!);
        const answer =
          command === "take" ? await baton.take(body.token!, body.as!, body.key!) : await baton.pass(body.token!, body.as!, body.to, body.key!);
        log({ command, token: body.token!, as: body.as!, answer: label(answer) });
        return reply(answer);
      },
    };
  }

  return { reply: reply({ error: "not-found" }) };
}

/** Answer one request with one baton. Never rejects: a failure is a 500 `internal`. */
export async function handleBaton(baton: Baton, log: Log, req: ApiRequest, options: { auth?: CallerVerifier; kinds?: KindBook } = {}): Promise<ApiReply> {
  try {
    // With auth configured the gate comes first (Requirements 19 and 20); otherwise the request goes through as it is.
    const gated = await gate(req, options.auth);
    if ("reply" in gated) return gated.reply;
    const plan = await planBaton(gated.req, log, options.kinds);
    return "reply" in plan ? plan.reply : await plan.run(baton);
  } catch {
    return reply({ error: "internal" });
  }
}
