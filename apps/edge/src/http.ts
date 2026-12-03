/** Between `Request`/`Response` and the plain (method, path, query, body) → (status, json) of the shared request logic. */

export const MAX_BODY_BYTES = 4096;
export const GHOST_JSON = "application/json; charset=utf-8";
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

/** A request for a Durable Object: the path and query given, and only the body and its type of the original. No other header goes on. */
export function forwardTo(pathAndQuery: string, method: string, text: string): Request {
  const url = new URL(pathAndQuery, "https://object.internal");
  return method === "GET" || method === "HEAD"
    ? new Request(url, { method })
    : new Request(url, { method, headers: { "content-type": "application/json" }, body: text });
}

export function toApiRequest(request: Request) {
  const url = new URL(request.url);
  return { method: request.method, path: url.pathname, query: url.searchParams, body: () => readLimited(request) };
}
