import type { Answer } from "./lines.ts";

/** The server's JSON answer, or the reason that it could not be reached. */
export type ClientResult = { answer: Answer } | { unreachable: string };

export interface ClientOptions {
  url: string;
  fetch?: typeof fetch;
  /** Waits between tries of a failed connection. Tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
  /** A team token (`obk_v1...`). Sent as `Authorization: Bearer <token>` on every request. Without one, nothing is sent. */
  token?: string;
}

const TRIES = 3;

/**
 * The one place that talks HTTP to the baton server. The CLI and the MCP tools both use it, so that a human at a terminal,
 * a CI job and an agent send the same requests and get the same answers. It knows nothing about exit codes or text.
 *
 * A request that fails to connect is sent again, up to 3 times, with the same body, so with the same idempotency key.
 * Throws if `url` is not a URL.
 */
export function createClient(options: ClientOptions) {
  const base = new URL(options.url).href.replace(/\/$/, "");
  const authorization: Record<string, string> = options.token ? { authorization: `Bearer ${options.token}` } : {};
  const fetchFn = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function call(method: "GET" | "POST", path: string, body?: Record<string, string>): Promise<ClientResult> {
    let why = "";
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      try {
        // The token (a team's credential) goes on every request as the Authorization header, and nowhere else.
        const headers: Record<string, string> = { ...(body ? { "content-type": "application/json" } : {}), ...authorization };
        const res = await fetchFn(base + path, {
          method,
          ...(Object.keys(headers).length > 0 ? { headers } : {}),
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        const data: unknown = await res.json();
        if (typeof data !== "object" || data === null || Array.isArray(data)) return { unreachable: "the server gave an answer that is not an object" };
        return { answer: data as Answer };
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
        if (attempt < TRIES) await sleep(200 * attempt);
      }
    }
    return { unreachable: `cannot reach ${base} after ${TRIES} tries (${why})` };
  }

  const enc = encodeURIComponent;
  return {
    status: (token: string) => call("GET", `/api/status?token=${enc(token)}`),
    take: (token: string, as: string, key: string) => call("POST", "/api/take", { token, as, key }),
    /** `to` undefined is a release. */
    pass: (token: string, as: string, to: string | undefined, key: string) =>
      call("POST", "/api/pass", to === undefined ? { token, as, key } : { token, as, to, key }),
    check: (token: string, as: string, fence: number) => call("GET", `/api/check?token=${enc(token)}&as=${enc(as)}&fence=${fence}`),
  };
}

export type Client = ReturnType<typeof createClient>;
