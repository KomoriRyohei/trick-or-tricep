import type { BatonStore } from "@one-baton/kit";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { createBaton, DEFAULT_HOLD_MS, readHoldMs } from "./src/baton.ts";

const MAX_BODY_BYTES = 4096;
const SHAPES = {
  take: ["as", "key", "token"],
  pass: ["as", "key", "to", "token"],
  /** A pass without `to`: the holder lets go, to the head of the queue if there is one. */
  release: ["as", "key", "token"],
} as const;

/** What a request leaves in the log. No address, no User-Agent, no key. */
export interface LogEntry {
  command: "take" | "pass" | "status" | "check";
  token?: string;
  as?: string;
  answer: string;
}

export interface ServerOptions {
  /** 0 picks a free port. Default 5180. */
  port?: number;
  /** The clock. The only place the server reads the real time is this default. */
  now?: () => number;
  store?: BatonStore;
  log?: (entry: LogEntry) => void;
  /** The hold time in milliseconds, at least 1000. Default 10 minutes (Requirement 17). */
  holdMs?: number;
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

function send(res: ServerResponse, a: Answer | { error: "not-found" | "internal" }, code?: number) {
  const status = code ?? ("error" in a && a.error === "not-found" ? 404 : "error" in a && a.error === "internal" ? 500 : httpStatus(a));
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(a));
}

/** The whole body, or `null` if it is larger than the limit. */
function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY_BYTES) chunks.push(c);
    });
    req.on("end", () => resolve(size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** An object with exactly these keys, all strings. Anything else is `null`. */
function parseBody(text: string | null, keys: readonly string[]): Record<string, string> | null {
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

/**
 * A function that handles one HTTP request, with its own baton and store. It does not listen: `startServer` listens with it,
 * and a host (apps/host) may mount it. Paths are the ones of the standalone server (`/api/take`); a host that serves it
 * under a prefix removes the prefix from `req.url` first.
 */
export function createRequestHandler(options: Omit<ServerOptions, "port"> = {}): (req: IncomingMessage, res: ServerResponse) => void {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((e: LogEntry) => console.log(JSON.stringify(e)));
  const baton = createBaton({
    now,
    ...(options.store ? { store: options.store } : {}),
    ...(options.holdMs === undefined ? {} : { holdMs: options.holdMs }),
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/api/status") {
      const token = url.searchParams.get("token") ?? "";
      const answer = await baton.status(token);
      log({ command: "status", token, answer: "result" in answer ? answer.result : answer.error });
      return send(res, answer);
    }

    if (req.method === "GET" && url.pathname === "/api/check") {
      const token = url.searchParams.get("token") ?? "";
      const as = url.searchParams.get("as") ?? "";
      const raw = url.searchParams.get("fence") ?? "";
      // Only digits count as a number here. Anything else reaches the core as NaN, which it refuses as bad-input.
      const fence = /^\d{1,15}$/.test(raw) ? Number(raw) : Number.NaN;
      const answer = await baton.check(token, as, fence);
      log({ command: "check", token, as, answer: "result" in answer ? answer.result : answer.error });
      return send(res, answer);
    }

    if (req.method === "POST" && (url.pathname === "/api/take" || url.pathname === "/api/pass")) {
      const command = url.pathname === "/api/take" ? "take" : "pass";
      const text = await readBody(req);
      const body: Record<string, string> | null =
        command === "take" ? parseBody(text, SHAPES.take) : (parseBody(text, SHAPES.pass) ?? parseBody(text, SHAPES.release));
      if (!body) {
        log({ command, answer: "bad-request" });
        return send(res, { error: "bad-request" });
      }
      const answer =
        command === "take"
          ? await baton.take(body.token!, body.as!, body.key!)
          : await baton.pass(body.token!, body.as!, body.to, body.key!);
      log({ command, token: body.token!, as: body.as!, answer: "result" in answer ? answer.result : answer.error });
      return send(res, answer);
    }

    send(res, { error: "not-found" });
  }

  return (req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, { error: "internal" });
      else res.end();
    });
  };
}

export async function startServer(options: ServerOptions = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(createRequestHandler(options));
  // Localhost only: the state is memory, and a name is a label, not a login.
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 5180, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        server.closeAllConnections();
      }),
  };
}

// `node server.ts` starts it. Importing it (the tests do) does not.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT === undefined ? 5180 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a whole number from 0 to 65535, got "${process.env.PORT}"`);
    process.exit(2);
  }
  let holdMs: number | undefined;
  try {
    holdMs = readHoldMs(process.env);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  }
  const { url } = await startServer({ port, ...(holdMs === undefined ? {} : { holdMs }) });
  console.log(`deploy-baton listening on ${url} (hold time ${holdMs ?? DEFAULT_HOLD_MS} ms)`);
}
