import { createCallerAuth, type BatonStore } from "@one-baton/kit";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { handleBaton, MAX_BODY_BYTES, type ApiReply, type LogEntry } from "./src/api.ts";
import { createBaton, DEFAULT_HOLD_MS, readHoldMs } from "./src/baton.ts";
import { readAuthSecrets } from "./src/gate.ts";
import { memoryKindBook } from "./src/kinds.ts";

export type { LogEntry };

export interface ServerOptions {
  /** 0 picks a free port. Default 5180. */
  port?: number;
  /** The clock. The only place the server reads the real time is this default. */
  now?: () => number;
  store?: BatonStore;
  log?: (entry: LogEntry) => void;
  /** The hold time in milliseconds, at least 1000. Default 10 minutes (Requirement 17). */
  holdMs?: number;
  /**
   * Secrets for team tokens (Requirement 19): the first signs, all verify, each at least 16 characters. Left out or empty:
   * no auth, and the server behaves as it always did. A secret that is too short makes `createRequestHandler` throw a TypeError.
   */
  secrets?: readonly string[];
}

function send(res: ServerResponse, r: ApiReply) {
  res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(r.body));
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

/**
 * A function that handles one HTTP request, with its own baton and store. It does not listen: `startServer` listens with it,
 * and a host (apps/host) may mount it. Paths are the ones of the standalone server (`/api/take`); a host that serves it
 * under a prefix removes the prefix from `req.url` first. The request logic itself is `src/api.ts`, shared with the edge Worker.
 */
export function createRequestHandler(options: Omit<ServerOptions, "port"> = {}): (req: IncomingMessage, res: ServerResponse) => void {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((e: LogEntry) => console.log(JSON.stringify(e)));
  const baton = createBaton({
    now,
    ...(options.store ? { store: options.store } : {}),
    ...(options.holdMs === undefined ? {} : { holdMs: options.holdMs }),
  });
  // The expiry of a token is judged by the same clock as everything else.
  const auth = options.secrets && options.secrets.length > 0 ? createCallerAuth({ secrets: options.secrets, now }) : undefined;
  const kinds = memoryKindBook();

  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const request = {
      method: req.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      body: () => readBody(req),
      authorization: req.headers.authorization ?? null,
    };
    handleBaton(baton, log, request, auth ? { auth, kinds } : {})
      .then((r) => send(res, r))
      .catch(() => {
        if (!res.headersSent) send(res, { status: 500, body: { error: "internal" } });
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
  const secrets = readAuthSecrets(process.env);
  let url: string;
  try {
    ({ url } = await startServer({ port, ...(holdMs === undefined ? {} : { holdMs }), secrets }));
  } catch (e) {
    // A secret that is too short: say so and do not start (Requirement 19.1).
    console.error(e instanceof TypeError ? `BATON_AUTH_SECRETS: ${e.message}` : e instanceof Error ? e.message : String(e));
    process.exit(2);
  }
  console.log(`deploy-baton listening on ${url} (hold time ${holdMs ?? DEFAULT_HOLD_MS} ms)`);
  if (secrets.length > 0) console.log("team tokens are on: a request with a token acts in its team, a request without one is the open playground");
}
