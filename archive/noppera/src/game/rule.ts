import type { AppWrite, PickRule } from "@one-baton/kit";
import { matchScore, partReport, strength, type Part } from "../face/match.ts";
import { decodePose, encodePose } from "../face/pose.ts";
import { sliderView } from "../face/sliders.ts";

/** A face is an encoded pose (57 numbers) and how it was made. */
export interface Face {
  t: string;
  src: "cam" | "slider";
}

/**
 * What the one ghost carries. Nothing here is an image.
 * While `arranging`, the new holder has not lent a face yet: until `arrangeBy` nobody can try,
 * and after it the ghost wears `provisional`, the face the holder made when taking it.
 * The previous holder's face is gone the moment the ghost changes hands.
 */
export interface GhostPayload {
  /** 1 for the first holder, +1 every time the ghost changes hands. */
  reign: number;
  owner: string;
  ownerName: string | null;
  phase: "open" | "arranging";
  arrangeBy: number | null;
  target: Face | null;
  provisional: Face | null;
}

/** One holder's time with the ghost. No face numbers. */
export interface Reign {
  who: string | null;
  /** People who tried three times and never made it. This is the holder's score. */
  turnedAway: number;
  from: number;
  to: number | null;
  /** The score of the copy that ended this reign. */
  stealScore: number | null;
}

export interface Tries {
  count: number;
  best: number;
}

export interface Notice {
  kind: "turned" | "stolen";
  who: string | null;
  score: number;
  at: number;
  turnedAway: number;
}

export const DEFAULT_THRESHOLD = 60;
/** Sliders can be set exactly, so a face made by hand has to score this much more. */
export const SLIDER_EXTRA = 10;
// One person gets three tries per holder (noppera Requirement 2.7).
export const MAX_TRIES = 3;
/** How long a new holder has to lend a face before the ghost wears the face they took it with. */
export const ARRANGE_MS = 10 * 60_000;
/** With sliders, a face has to leave at least this much to match, or there is nothing to try. */
const MIN_SLIDER_TARGET = 0.5;
const INBOX_KEEP = 20;

export const reignKey = (token: string, reign: number) => `${token}:reign:${reign}`;
export const tryKey = (token: string, reign: number, participant: string) => `${token}:try:${reign}:${participant}`;
export const inboxKey = (token: string, participant: string) => `${token}:inbox:${participant}`;

/** The app records a try reads. The server passes these as `appReads`, so they are checked at commit. */
export const attemptReads = (token: string, payload: GhostPayload, participant: string): string[] => [
  tryKey(token, payload.reign, participant),
  reignKey(token, payload.reign),
  inboxKey(token, payload.owner),
];

/** The face the ghost wears right now, or null while its new holder still has time to lend one. */
export function currentFace(payload: GhostPayload, now: number): Face | null {
  if (payload.phase === "open") return payload.target;
  return payload.arrangeBy !== null && now >= payload.arrangeBy ? payload.provisional : null;
}

export interface AttemptInput {
  pose: Uint8Array;
  src: "cam" | "slider";
  /** How the challenger is shown to the holder ("the person with bed hair"). Never a real name. */
  name: string | null;
}

export interface AttemptResult {
  score: number;
  passed: boolean;
  /** The score that was needed. */
  limit: number;
  triesLeft: number;
  worst: Part | null;
  best: Part | null;
}

export const limitFor = (src: "cam" | "slider", threshold: number) => threshold + (src === "slider" ? SLIDER_EXTRA : 0);

/** What a try made with `src` is scored against. */
export function scoringTarget(face: Face, src: "cam" | "slider"): Uint8Array | null {
  const pose = decodePose(face.t);
  if (!pose) return null;
  return src === "slider" ? sliderView(pose) : pose;
}

/**
 * The rule for one try at the ghost. It is built per request around the challenger's face and is pure:
 * the kit calls it inside its decision, and everything it returns is committed in one transaction or not at all.
 *
 *  - The score is computed here, against the stored face. Nothing the client claims is used.
 *  - One person gets three tries per holder. A fourth is refused and writes nothing.
 *  - A failed try changes neither the holder nor the ghost. The third failure turns the challenger away: +1 for the holder.
 *  - A try at or above the limit takes the ghost. The old face is dropped, and the copy that won is kept
 *    only as the face the ghost will wear if its new holder lends none in time.
 */
export function attemptRule(token: string, input: AttemptInput, threshold: number = DEFAULT_THRESHOLD): PickRule<GhostPayload> {
  return {
    pick(payload, _index, ctx) {
      const face = currentFace(payload, ctx.now);
      if (!face) throw new Error("the ghost has no face to copy yet");
      const target = scoringTarget(face, input.src);
      if (!target) throw new Error("the stored face is not a pose");
      if (input.src === "slider" && strength(target) < MIN_SLIDER_TARGET) throw new Error("this face cannot be copied with sliders");

      const keys = { tries: tryKey(token, payload.reign, ctx.participant), reign: reignKey(token, payload.reign), inbox: inboxKey(token, payload.owner) };
      for (const key of Object.values(keys)) if (!(key in ctx.app)) throw new Error(`the try must read ${key}`);
      const tries = (ctx.app[keys.tries]?.value as Tries | undefined) ?? { count: 0, best: 0 };
      if (tries.count >= MAX_TRIES) throw new Error("no tries left against this holder");

      const reign = (ctx.app[keys.reign]?.value as Reign | undefined) ?? { who: payload.ownerName, turnedAway: 0, from: 0, to: null, stealScore: null };
      const inbox = (ctx.app[keys.inbox]?.value as Notice[] | undefined) ?? [];
      const put = (key: string, value: unknown): AppWrite => ({ key, expectRev: ctx.app[key]?.rev ?? null, value });
      const notify = (notice: Notice) => put(keys.inbox, [...inbox, notice].slice(-INBOX_KEEP));

      const score = matchScore(target, input.pose);
      const limit = limitFor(input.src, threshold);
      const report = partReport(target, input.pose);

      if (score >= limit) {
        const result: AttemptResult = { score, passed: true, limit, triesLeft: MAX_TRIES - tries.count - 1, ...report };
        return {
          handover: true,
          drawn: result,
          payload: {
            reign: payload.reign + 1,
            owner: ctx.participant,
            ownerName: input.name,
            phase: "arranging",
            arrangeBy: ctx.now + ARRANGE_MS,
            target: null,
            provisional: { t: encodePose(input.pose), src: input.src },
          },
          appWrites: [
            put(keys.reign, { ...reign, to: ctx.now, stealScore: score } satisfies Reign),
            { key: reignKey(token, payload.reign + 1), expectRev: null, value: { who: input.name, turnedAway: 0, from: ctx.now, to: null, stealScore: null } satisfies Reign },
            notify({ kind: "stolen", who: input.name, score, at: ctx.now, turnedAway: reign.turnedAway }),
          ],
        };
      }

      const count = tries.count + 1;
      const best = Math.max(tries.best, score);
      const appWrites: AppWrite[] = [put(keys.tries, { count, best } satisfies Tries)];
      if (count === MAX_TRIES) {
        const turnedAway = reign.turnedAway + 1;
        appWrites.push(put(keys.reign, { ...reign, turnedAway } satisfies Reign), notify({ kind: "turned", who: input.name, score: best, at: ctx.now, turnedAway }));
      }
      const result: AttemptResult = { score, passed: false, limit, triesLeft: MAX_TRIES - count, ...report };
      return { handover: false, drawn: result, payload, appWrites };
    },
  };
}

/** The payload after its holder lends a face. */
export const lend = (payload: GhostPayload, face: Face): GhostPayload => ({ ...payload, phase: "open", arrangeBy: null, target: face, provisional: null });
