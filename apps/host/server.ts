/**
 * One Node process that serves both samples, for a container behind a TLS-terminating proxy.
 *   node server.ts        (from apps/host; HOST default 127.0.0.1, PORT default 8080)
 *
 *   /healthz      200 "ok", answered here, touches neither app
 *   /baton/...    Deploy Baton, with the prefix removed (/baton/api/take is its /api/take)
 *   everything else  Bone Classic (/, /api/*, /src/*), with the house judge only (there is no AI off Cloudflare)
 *
 * The state of both apps is memory inside this process, so it must run as exactly one instance.
 * It speaks plain HTTP; the HTTPS that the microphone needs in the browser is the proxy's job.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readHoldMs } from "../../archive/deploy-baton/src/baton.ts";
import { readAuthSecrets } from "../../archive/deploy-baton/src/gate.ts";
import { BOARD_FILES, boardPage } from "../../archive/deploy-baton/src/board-page.ts";
import { createRequestHandler } from "../../archive/deploy-baton/server.ts";
import { rewriteSpecifiers } from "../edge/build/assets.ts";
import { createBoneHandler } from "../bone-classic/server.ts";

export const BATON_PREFIX = "/baton";

export interface HostOptions {
  /** Default 127.0.0.1. A container sets 0.0.0.0. */
  host?: string;
  /** 0 picks a free port. Default 8080. */
  port?: number;
  /** Deploy Baton's hold time in milliseconds (at least 1000). Default 10 minutes. */
  holdMs?: number;
  /** Secrets for Deploy Baton's team tokens (BATON_AUTH_SECRETS). Left out or empty: no auth, as before. */
  secrets?: readonly string[];
}

/** The pathname of a request target, without the query. */
const pathOf = (target: string) => target.split(/[?#]/, 1)[0]!;

const boardSources = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "archive", "deploy-baton", "src");

/** `/board/board.js` and `/board/board-client.js`: the board's two modules, types stripped, as the edge build writes them. */
async function sendBoardScript(name: string, res: ServerResponse): Promise<void> {
  try {
    const source = await readFile(join(boardSources, `${name}.ts`), "utf8");
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
    res.end(rewriteSpecifiers(stripTypeScriptTypes(source)));
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  }
}

/** The address a browser used, for the commands on the board. Behind a TLS-terminating proxy, `x-forwarded-proto` says https. */
function originOf(req: IncomingMessage): string {
  const proto = req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
  return `${proto}://${req.headers.host ?? "localhost"}`;
}

export function createHostHandler(options: { holdMs?: number; secrets?: readonly string[] } = {}): (req: IncomingMessage, res: ServerResponse) => void {
  // One handler, so one baton and one store, for as long as the process lives. No request log line carries an address.
  const teams = (options.secrets?.length ?? 0) > 0;
  const bone = createBoneHandler();
  const baton = createRequestHandler({
    ...(options.holdMs === undefined ? {} : { holdMs: options.holdMs }),
    ...(options.secrets === undefined ? {} : { secrets: options.secrets }),
  });
  return (req, res) => {
    const target = req.url ?? "/";
    const path = pathOf(target);
    if (req.method === "GET" && path === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end("ok");
      return;
    }
    // The read-only board of Deploy Baton (the same page as the edge Worker serves) and its script.
    if (req.method === "GET" && (path === BATON_PREFIX || path === BATON_PREFIX + "/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(boardPage(originOf(req) + BATON_PREFIX, { teams }));
      return;
    }
    const board = /^\/board\/([a-z-]+)\.js$/.exec(path);
    if (req.method === "GET" && board && (BOARD_FILES as readonly string[]).includes(board[1]!)) {
      void sendBoardScript(board[1]!, res);
      return;
    }
    if (path === BATON_PREFIX || path.startsWith(BATON_PREFIX + "/")) {
      const rest = target.slice(BATON_PREFIX.length);
      req.url = rest === "" || rest.startsWith("?") ? "/" + rest : rest;
      baton(req, res);
      return;
    }
    bone(req, res);
  };
}

export async function startHost(options: HostOptions = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(
    createHostHandler({
      ...(options.holdMs === undefined ? {} : { holdMs: options.holdMs }),
      ...(options.secrets === undefined ? {} : { secrets: options.secrets }),
    }),
  );
  const host = options.host ?? "127.0.0.1";
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 8080, host, resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        server.closeAllConnections();
      }),
  };
}

// `node server.ts` starts it. Importing it (the tests do) does not.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT === undefined ? 8080 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a whole number from 0 to 65535, got "${process.env.PORT}"`);
    process.exit(2);
  }
  const host = process.env.HOST || "127.0.0.1";
  let holdMs: number | undefined;
  try {
    holdMs = readHoldMs(process.env);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  }
  try {
    await startHost({ host, port, ...(holdMs === undefined ? {} : { holdMs }), secrets: readAuthSecrets(process.env) });
  } catch (e) {
    console.error(e instanceof TypeError ? `BATON_AUTH_SECRETS: ${e.message}` : e instanceof Error ? e.message : String(e));
    process.exit(2);
  }
  console.log(`one-baton host listening on http://${host}:${port}  (Bone Classic at /, Deploy Baton at ${BATON_PREFIX}, health at /healthz; run exactly one instance)`);
}
