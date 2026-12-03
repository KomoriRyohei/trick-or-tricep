/** Between `Request`/`Response` and the plain (method, path, query, body) → (status, json) of the shared request logic. */

export const MAX_BODY_BYTES = 4096;
/** Bone Classic's JSON (and the archived ghost's: the same type). */
export const API_JSON = "application/json; charset=utf-8";
export const GHOST_JSON = API_JSON;
export const BATON_JSON = "application/json";

/** The body as text, or `null` if it is longer than `maxBytes`. Stops reading at the limit. */
export async function readLimited(request: Request, maxBytes: number = MAX_BODY_BYTES): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export function jsonResponse(reply: { status: number; body: unknown }, contentType: string): Response {
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": contentType, "cache-control": "no-store" } });
}

/** Set by the Worker, never taken from a client: who a verified Deploy Baton request is from. Only the Worker can reach an object. */
export const CALLER_HEADER = "x-baton-caller";

export interface ForwardedCaller {
  team: string;
  name: string;
  kind: "person" | "ci" | "agent";
}

/** A request for a Durable Object: the path and query given, and only the body and its type of the original. No other header goes on, except the caller of a verified team request. */
export function forwardTo(pathAndQuery: string, method: string, text: string, caller?: ForwardedCaller): Request {
  const url = new URL(pathAndQuery, "https://object.internal");
  const extra: Record<string, string> = caller ? { [CALLER_HEADER]: JSON.stringify(caller) } : {};
  return method === "GET" || method === "HEAD"
    ? new Request(url, { method, ...(caller ? { headers: extra } : {}) })
    : new Request(url, { method, headers: { "content-type": "application/json", ...extra }, body: text });
}

/** The caller the Worker attached, checked again; `null` if there is none or it is not the expected shape. */
export function readCaller(header: string | null): ForwardedCaller | null {
  if (!header) return null;
  try {
    const v: unknown = JSON.parse(header);
    if (typeof v !== "object" || v === null) return null;
    const o = v as Record<string, unknown>;
    const kind = o.kind;
    if (typeof o.team !== "string" || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(o.team)) return null;
    if (typeof o.name !== "string" || !/^[a-z0-9][a-z0-9._:-]{0,63}$/.test(o.name)) return null;
    if (kind !== "person" && kind !== "ci" && kind !== "agent") return null;
    return { team: o.team, name: o.name, kind };
  } catch {
    return null;
  }
}

export function toApiRequest(request: Request) {
  const url = new URL(request.url);
  const caller = readCaller(request.headers.get(CALLER_HEADER));
  return { method: request.method, path: url.pathname, query: url.searchParams, body: () => readLimited(request), ...(caller ? { caller } : {}) };
}
