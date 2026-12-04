/**
 * What the request logic of the hall shares with the hosts (the Node server and the edge Worker): the shape of a request and of a reply.
 * The arena's routes (`planBone`, `handleBone`) are gone with the arena (requirements 23.34); the hall's are in `hall-api.ts`.
 */
export interface ApiReply {
  status: number;
  body: unknown;
}

export interface ApiRequest {
  method: string;
  /** The pathname without the query. */
  path: string;
  query: URLSearchParams;
  /** The body as text, or `null` if it is too large. Only the routes that need a body call it. */
  body(): Promise<string | null>;
}

export const MAX_BODY_CHARS = 4096;
