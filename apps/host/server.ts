/**
 * One Node process that serves both samples, for a container behind a TLS-terminating proxy.
 *   node server.ts        (from apps/host; HOST default 127.0.0.1, PORT default 8080)
 *
 *   /healthz      200 "ok", answered here, touches neither app
 *   /baton/...    Deploy Baton, with the prefix removed (/baton/api/take is its /api/take)
 *   everything else  the Faceless Ghost (/, /api/*, /src/*, /mediapipe/*, /models/*)
 *
 * The state of both apps is memory inside this process, so it must run as exactly one instance.
 * It speaks plain HTTP; the HTTPS that the camera needs in the browser is the proxy's job.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { readHoldMs } from "../deploy-baton/src/baton.ts";
import { createRequestHandler } from "../deploy-baton/server.ts";
import { handleRequest as ghost } from "../noppera/server.ts";

export const BATON_PREFIX = "/baton";

export interface HostOptions {
  /** Default 127.0.0.1. A container sets 0.0.0.0. */
  host?: string;
  /** 0 picks a free port. Default 8080. */
  port?: number;
  /** Deploy Baton's hold time in milliseconds (at least 1000). Default 10 minutes. */
  holdMs?: number;
}

/** The pathname of a request target, without the query. */
const pathOf = (target: string) => target.split(/[?#]/, 1)[0]!;

export function createHostHandler(options: { holdMs?: number } = {}): (req: IncomingMessage, res: ServerResponse) => void {
  // One handler, so one baton and one store, for as long as the process lives. No request log line carries an address.
  const baton = createRequestHandler(options.holdMs === undefined ? {} : { holdMs: options.holdMs });
  return (req, res) => {
    const target = req.url ?? "/";
    const path = pathOf(target);
    if (req.method === "GET" && path === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end("ok");
      return;
    }
    if (path === BATON_PREFIX || path.startsWith(BATON_PREFIX + "/")) {
      const rest = target.slice(BATON_PREFIX.length);
      req.url = rest === "" || rest.startsWith("?") ? "/" + rest : rest;
      baton(req, res);
      return;
    }
    ghost(req, res);
  };
}

export async function startHost(options: HostOptions = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(createHostHandler(options.holdMs === undefined ? {} : { holdMs: options.holdMs }));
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
  await startHost({ host, port, ...(holdMs === undefined ? {} : { holdMs }) });
  console.log(`one-baton host listening on http://${host}:${port}  (ghost at /, Deploy Baton at ${BATON_PREFIX}, health at /healthz; run exactly one instance)`);
}
