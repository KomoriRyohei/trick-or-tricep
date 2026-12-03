import { createBatonKit, type BatonStore } from "@one-baton/kit";
import { MIN_STRENGTH, strength } from "../face/match.ts";
import { decodePose, encodePose } from "../face/pose.ts";
import {
  attemptReads, attemptRule, currentFace, DEFAULT_THRESHOLD, inboxKey, lend, limitFor, MAX_TRIES, reignKey, scoringTarget, tryKey,
  type AttemptInput, type AttemptResult, type Face, type GhostPayload, type Notice, type Reign, type Tries,
} from "./rule.ts";

export type Refusal = "holder" | "no-face" | "no-tries" | "cannot" | "taken" | "busy";
export type AttemptOutcome = { ok: true; result: AttemptResult } | { ok: false; reason: Refusal };
export type WearOutcome = { ok: true } | { ok: false; reason: "not-holder" | "too-plain" | "busy" };

export interface View {
  rev: number;
  isHolder: boolean;
  ownerName: string | null;
  reign: number;
  phase: "open" | "arranging";
  /** The face to copy right now, or null while the new holder is still deciding. */
  face: Face | null;
  /** True when the face shown is the one the holder took the ghost with, because they lent none in time. */
  provisional: boolean;
  /** Milliseconds the new holder still has, or null. */
  arrangeInMs: number | null;
  turnedAway: number;
  triesLeft: number;
  threshold: number;
  sliderThreshold: number;
  minStrength: number;
  notices: Notice[];
  /** Newest first. No face numbers. */
  reigns: (Reign & { reign: number })[];
}

export interface GameOptions {
  store: BatonStore;
  /** The clock, per token: demo tokens run fast, the real one does not. */
  now: (token: string) => number;
  threshold?: number;
}

/** The game on top of the kit. The server and the tests both go through here. */
export function createGame(options: GameOptions) {
  const { store } = options;
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const kit = (token: string, input?: AttemptInput) =>
    createBatonKit<GhostPayload>({ store, now: () => options.now(token), config: { policy: "pick", ...(input ? { rule: attemptRule(token, input, threshold) } : {}) } });

  return {
    threshold,

    /** Create the ghost with its first holder and, if given, the face it starts with. */
    async start(token: string, holder: string, name: string | null, face: Face | null): Promise<void> {
      const at = options.now(token);
      await kit(token).createToken({
        tokenId: token,
        firstHolder: holder,
        payload: { reign: 1, owner: holder, ownerName: name, phase: face ? "open" : "arranging", arrangeBy: face ? null : at, target: face, provisional: null },
      });
    },

    async exists(token: string): Promise<boolean> {
      return (await kit(token).peek(token)) !== null;
    },

    /** One try at the ghost. The score, the count of tries and the holder's points are written together or not at all. */
    async attempt(token: string, participant: string, input: AttemptInput, key: string): Promise<AttemptOutcome> {
      for (let round = 0; round < 10; round++) {
        // A resend of a try that already settled (its response was lost) gets the answer it settled with.
        // It is looked up here because each round reads a newer version, which makes the kit's own request differ.
        const settled = await store.getIdempotency(token, key);
        if (settled && "result" in settled.outcome && settled.outcome.result === "picked") return { ok: true, result: settled.outcome.drawn as AttemptResult };
        const seen = await kit(token).peek(token, participant);
        if (!seen) return { ok: false, reason: "taken" };
        const reads = attemptReads(token, seen.payload, participant);
        const outcome = await kit(token, input).pick(token, { participant, index: 0, expectVersion: seen.rev, idempotencyKey: key, appReads: reads });
        if ("result" in outcome && outcome.result === "picked") return { ok: true, result: outcome.drawn as AttemptResult };
        // Someone else's try landed in between. The face may still be there: look again and judge against what is stored now.
        if ("error" in outcome && outcome.error === "CONTENDED") continue;
        if ("error" in outcome && outcome.error === "SELF_PASS") return { ok: false, reason: "holder" };
        // The rule refused. Say why, from what was read.
        const face = currentFace(seen.payload, options.now(token));
        if (!face) return { ok: false, reason: "no-face" };
        const tries = (await store.getApp([reads[0]!]))[reads[0]!]?.value as Tries | undefined;
        if ((tries?.count ?? 0) >= MAX_TRIES) return { ok: false, reason: "no-tries" };
        return { ok: false, reason: input.src === "slider" ? "cannot" : "taken" };
      }
      return { ok: false, reason: "busy" };
    },

    /** The holder lends a face. Too plain a face is refused here too, whatever the client checked. */
    async wear(token: string, participant: string, face: Face, key: string): Promise<WearOutcome> {
      const pose = decodePose(face.t);
      if (!pose || strength(pose) < MIN_STRENGTH) return { ok: false, reason: "too-plain" };
      const seen = await kit(token).peek(token, participant);
      if (!seen?.isHolder) return { ok: false, reason: "not-holder" };
      const outcome = await kit(token).arrange(token, { from: participant, payload: lend(seen.payload, { t: encodePose(pose), src: face.src }), idempotencyKey: key });
      if ("error" in outcome) return { ok: false, reason: outcome.error === "NOT_HOLDER" ? "not-holder" : "busy" };
      return { ok: true };
    },

    async view(token: string, participant: string): Promise<View | null> {
      const seen = await kit(token).peek(token, participant);
      if (!seen) return null;
      const p = seen.payload;
      const now = options.now(token);
      const reignKeys = Array.from({ length: p.reign }, (_, i) => reignKey(token, i + 1));
      const mine = { tries: tryKey(token, p.reign, participant), inbox: inboxKey(token, participant) };
      const app = await store.getApp([...reignKeys, mine.tries, mine.inbox]);
      const reigns = reignKeys
        .map((key, i) => ({ reign: i + 1, ...((app[key]?.value as Reign | undefined) ?? { who: i + 1 === p.reign ? p.ownerName : null, turnedAway: 0, from: 0, to: null, stealScore: null }) }))
        .reverse();
      const face = currentFace(p, now);
      return {
        rev: seen.rev,
        isHolder: seen.isHolder,
        ownerName: p.ownerName,
        reign: p.reign,
        phase: p.phase,
        face,
        provisional: p.phase === "arranging" && face !== null,
        arrangeInMs: p.phase === "arranging" && p.arrangeBy !== null && face === null ? p.arrangeBy - now : null,
        turnedAway: reigns[0]!.turnedAway,
        triesLeft: MAX_TRIES - ((app[mine.tries]?.value as Tries | undefined)?.count ?? 0),
        threshold: limitFor("cam", threshold),
        sliderThreshold: limitFor("slider", threshold),
        minStrength: MIN_STRENGTH,
        notices: ((app[mine.inbox]?.value as Notice[] | undefined) ?? []).slice().reverse(),
        reigns,
      };
    },

    async holders(token: string): Promise<number> {
      return (await kit(token).history(token))?.holders ?? 0;
    },
  };
}

export type Game = ReturnType<typeof createGame>;
export { scoringTarget };
