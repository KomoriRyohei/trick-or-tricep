/**
 * One Node process that serves Trick or Tricep, for a container behind a TLS-terminating proxy.
 *   node server.ts        (from apps/host; HOST default 127.0.0.1, PORT default 8080)
 *
 *   /healthz      200 "ok", answered here, touches nothing else
 *   everything else  Trick or Tricep (/, /api/hall/*, /src/*, /fonts/*, /vendor/*), with the house judge only (there is no AI off Cloudflare)
 *
 * The state is memory inside this process, so it must run as exactly one instance.
 * It speaks plain HTTP; the HTTPS that the microphone needs in the browser is the proxy's job.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { createBoneHandler } from "../bone-classic/server.ts";

export interface HostOptions {
  /** Default 127.0.0.1. A container sets 0.0.0.0. */
  host?: string;
  /** 0 picks a free port. Default 8080. */
  port?: number;
}

/** The pathname of a request target, without the query. */
const pathOf = (target: string) => target.split(/[?#]/, 1)[0]!;

export function createHostHandler(): (req: IncomingMessage, res: ServerResponse) => void {
  // One handler, so one set of contests in memory, for as long as the process lives. No request log line carries an address.
  const hall = createBoneHandler();
  return (req, res) => {
    if (req.method === "GET" && pathOf(req.url ?? "/") === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end("ok");
      return;
    }
    hall(req, res);
  };
}

export async function startHost(options: HostOptions = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(createHostHandler());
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
  try {
    await startHost({ host, port });
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  }
  console.log(`Trick or Tricep host listening on http://${host}:${port}  (the hall at /, health at /healthz; run exactly one instance)`);
}
