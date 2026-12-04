/** The page's calls to the server. Words and numbers only: an id, a name, the recognised words, one loudness number. */
export interface MicView {
  state: "free" | "held" | "delivered";
  holder: string | null;
  holderIsMe: boolean;
  myTurn: boolean;
  fence: number;
  leftMs: number;
  waiting: number;
  position: number | null;
}

export interface BeltView {
  score: number;
  name: string;
  shout: string | null;
  at: number;
  version: number;
  mine: boolean;
}

export interface StateView {
  now: number;
  pose: { index: number; id: string; name: string; msLeft: number };
  /** The contestant the server works out too (the page makes its own from the clock; this is for tests). */
  contestant?: { set: number; kind: string; number: number; name: string; quirks: string[] };
  /** The tag team: whether the camera option is offered (`TAG_CAMERA`, requirements 22.25). */
  tag?: { camera: boolean };
  mic: MicView;
  belt: BeltView;
  hall: { name: string; score: number; shout: string | null; at: number }[];
  audience: { here: number; shown: number; cheers: number; recent: number };
  record: { seq: number; at: number; text: string }[];
  /** Mine only: attempts that were not entered ("not entered: not a call"). Never the words. */
  notEntered?: { at: number; fence: number; text: string }[];
  judge: "ai" | "house";
}

export type TakeAnswer =
  | { result: "received" | "already-holding"; fence: number; leftMs: number }
  | { result: "queued"; position: number }
  | { result: "lost"; holder: string; fence: number }
  | { error: string };

export interface ShoutResult {
  ok: true;
  total: number;
  parts: { bite: number; form: number; fit: number; volume: number };
  comment: string;
  judge: "ai" | "house";
  moderated: boolean;
  shown: boolean;
  empty: boolean;
  name: string;
  fence: number;
  took: boolean;
  beltScore: number;
  /** False when the shout was not a call the belt could take (not moderated, not empty): the score is the same. */
  entered?: boolean;
}

export type ShoutAnswer = ShoutResult | { refused: true; reason: string; fence: number; currentFence: number } | { error: string };

export function createApi(arena: string) {
  const q = `arena=${encodeURIComponent(arena)}`;
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(path, { cache: "no-store", ...init });
    return (await res.json()) as T;
  }
  const post = <T>(path: string, body: unknown): Promise<T> =>
    call<T>(`${path}?${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return {
    state: (me: string, seat: string): Promise<StateView> => call(`/api/state?${q}&me=${encodeURIComponent(me)}&seat=${encodeURIComponent(seat)}`),
    take: (body: { me: string; seat: string; key: string; name: string }): Promise<TakeAnswer> => post("/api/take", body),
    shout: (body: {
      me: string;
      seat: string;
      key: string;
      fence: number;
      text: string;
      loud: number;
      name: string;
      typed?: boolean;
      /** The tag team: the kind and set of the player's monster and the pose just called (requirements 22.9). */
      tag?: { kind: string; set: number; pose: string };
      /** The athlete's pose score, a number from 0 to 100 and nothing else about the athlete (requirements 22.15). */
      pose?: number;
      /** The pose came from `?pose=auto` (test arenas only). */
      simpose?: boolean;
    }): Promise<ShoutAnswer> => post("/api/shout", body),
    cheer: (me: string): Promise<unknown> => post("/api/cheer", { me }),
  };
}
