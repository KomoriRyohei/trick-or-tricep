import { createHash, randomUUID } from "node:crypto";
import { normalizeName, validKey, validToken } from "./names.ts";

export interface RunResult {
  /** 0: holds it / done. 1: not the holder, queued, or refused. 2: wrong use, or the server cannot be reached. */
  code: number;
  out: string;
  err: string;
}

export type Env = Readonly<Record<string, string | undefined>>;

export interface RunOptions {
  /** Waits between tries of a failed connection. Tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => string;
}

const DEFAULT_URL = "http://127.0.0.1:5180";
const TRIES = 3;
const USAGE = "usage: baton status <token> | baton take <token> | baton pass <token> @name   [--as name] [--key key]";

const set = (v: string | undefined): v is string => v !== undefined && v !== "";

/**
 * The idempotency key of one request. Pure: the random part is a parameter.
 * `--key`, else `BATON_KEY`, else (in GitHub Actions) one derived from `GITHUB_RUN_ID`, else one random key per run of the command.
 * The derived key holds the run id and the command, and a hash of the token and the caller, so that a take and a pass of one run,
 * or two jobs of one run, never share a key, and no choice of `:` in a name can make two requests look alike.
 */
export function deriveKey(input: {
  command: "take" | "pass";
  token: string;
  who: string;
  /** The named next holder of a pass. Left out for a take and for a release. */
  target?: string | undefined;
  flagKey?: string | undefined;
  env: Env;
  random?: () => string;
}): string {
  if (set(input.flagKey)) return input.flagKey;
  if (set(input.env.BATON_KEY)) return input.env.BATON_KEY;
  const runId = input.env.GITHUB_RUN_ID;
  if (set(runId)) {
    // A release has no target, so its parts are one shorter than a named pass: the two never hash alike.
    const parts = input.target === undefined ? [input.token, input.who] : [input.token, input.who, input.target];
    const who = createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
    const plain = `gha:${runId}:${input.command}:${who}`;
    if (validKey(plain)) return plain;
    // A run id that is odd or very long: hash everything. The prefix keeps this form apart from the one above.
    return `gha-h:${createHash("sha256").update(JSON.stringify([runId, input.command, ...parts])).digest("hex")}`;
  }
  return `cli:${(input.random ?? randomUUID)()}`;
}

function parseArgs(argv: readonly string[]): { positional: string[]; as?: string; key?: string } | string {
  const out: { positional: string[]; as?: string; key?: string } = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const m = /^--(as|key)(?:=(.*))?$/.exec(a);
    if (m) {
      const value = m[2] !== undefined ? m[2] : argv[++i];
      if (value === undefined) return `${a} needs a value`;
      out[m[1] as "as" | "key"] = value;
    } else if (a.startsWith("--")) {
      return `unknown option ${a}`;
    } else {
      out.positional.push(a);
    }
  }
  return out;
}

const minutes = (ms: number): string => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

type Data = Record<string, unknown>;

export async function run(argv: readonly string[], env: Env, fetchFn: typeof fetch = fetch, options: RunOptions = {}): Promise<RunResult> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const done = (code: number, out = "", err = ""): RunResult => ({ code, out: out ? `${out}\n` : "", err: err ? `${err}\n` : "" });
  const usage = (why: string) => done(2, "", `${why}\n${USAGE}`);

  const args = parseArgs(argv);
  if (typeof args === "string") return usage(args);
  const [command, token, target, ...extra] = args.positional;
  if (command !== "status" && command !== "take" && command !== "pass") return usage(command ? `unknown command ${command}` : "no command");
  if (!validToken(token)) return usage("a token id is needed (letters, digits and . _ : / -)");
  // `pass <token> @name` names the next holder. `pass <token>` releases: to the head of the queue, or let go.
  if (extra.length > 0 || (command !== "pass" && target !== undefined)) return usage("wrong number of arguments");

  let base: string;
  try {
    base = new URL(set(env.BATON_URL) ? env.BATON_URL : DEFAULT_URL).href.replace(/\/$/, "");
  } catch {
    return usage("BATON_URL is not a URL");
  }

  // The caller's name comes from --as or BATON_AS. Never from the machine.
  let who = "";
  if (command !== "status") {
    const raw = args.as !== undefined ? args.as : env.BATON_AS;
    if (!set(raw)) return usage("who are you? use --as or BATON_AS");
    const name = normalizeName(raw);
    if (!name) return usage(`"${raw}" is not a name (letters, digits and . _ : -, up to 64)`);
    who = name;
  }
  let next: string | undefined;
  if (command === "pass" && target !== undefined) {
    const name = normalizeName(target);
    if (!name) return usage(`"${target}" is not a name`);
    next = name;
  }

  /** The same request, sent up to three times if the connection fails. The key does not change between tries. */
  async function call(method: "GET" | "POST", path: string, body?: Data): Promise<{ data: Data } | { why: string }> {
    let why = "";
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      try {
        const res = await fetchFn(base + path, {
          method,
          ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
        });
        const data: unknown = await res.json();
        if (typeof data !== "object" || data === null || Array.isArray(data)) return { why: "the server gave an answer that is not an object" };
        return { data: data as Data };
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
        if (attempt < TRIES) await sleep(200 * attempt);
      }
    }
    return { why: `cannot reach ${base} after ${TRIES} tries (${why})` };
  }

  const statusPath = `/api/status?token=${encodeURIComponent(token)}`;

  if (command === "status") {
    const r = await call("GET", statusPath);
    if ("why" in r) return done(2, "", r.why);
    const d = r.data;
    if (d.result !== "status") return done(1, "", d.error === "no-such-token" ? "no such token" : String(d.error));
    const queue = d.queue as string[];
    return done(
      0,
      [
        `holder: ${d.holder} (${d.state})`,
        `held for: ${minutes(d.heldForMs as number)}`,
        `left: ${minutes(d.leftMs as number)}`,
        `queue: ${queue.length ? queue.join(", ") : "empty"}`,
      ].join("\n"),
    );
  }

  const key = deriveKey({ command, token, who, target: next, flagKey: args.key, env, ...(options.random ? { random: options.random } : {}) });
  const r = await call(
    "POST",
    `/api/${command}`,
    command === "pass" && next !== undefined ? { token, as: who, to: next, key } : { token, as: who, key },
  );
  if ("why" in r) return done(2, "", r.why);
  const d = r.data;

  if (d.error === "bad-request") return done(2, "", "the server did not accept the request");
  if (typeof d.error === "string") return done(1, "", `refused: ${d.error}`);

  if (command === "pass") {
    if (d.result === "handed") return done(0, `passed to ${d.to}`);
    if (d.result === "released") return done(0, "released");
    return done(2, "", "unexpected answer");
  }

  if (d.result === "queued") return done(1, `queued (${d.position})`);
  if (d.result !== "received" && d.result !== "already-holding") return done(2, "", "unexpected answer");

  // A resend of an old take gets its old answer (the kit's idempotency). A deploy must not rest on an answer that is no longer true.
  const s = await call("GET", statusPath);
  if ("why" in s) return done(2, "", s.why);
  if (s.data.result !== "status") return done(1, "", "lost: no such token");
  // The releaser is still the holder on record, but has let go: another caller may receive the token at any moment.
  if (s.data.holder === who && s.data.state === "released") return done(1, "", "lost: you released it");
  if (s.data.holder !== who || s.data.state !== "held") return done(1, "", `lost: held by ${s.data.holder}${s.data.state === "delivered" ? " (not confirmed yet)" : ""}`);
  return done(0, d.result === "received" ? "received" : "already holding");
}
