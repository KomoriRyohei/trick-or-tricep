import type { PickRule } from "@one-baton/kit";

/** What the one ghost carries. `face` is an encoded pose (numbers only), or null while the new holder has not lent a face yet. */
export interface GhostPayload {
  /** Who lent the face it wears now. */
  owner: string;
  face: string | null;
  /** How many people have failed to copy this face. Each one is a point for the owner. */
  fails: number;
}

export const DEFAULT_THRESHOLD = 60;
export const pointsKey = (participant: string) => `points:${participant}`;

/**
 * The kit's pick rule for the ghost. The "index" is the match score (0..100) the server computed for the attempt.
 * At or above the threshold the ghost changes hands and loses its face until the new holder lends one.
 * Below it, the ghost stays and its owner gets a point, in the same transaction.
 */
export function ghostRule(threshold: number = DEFAULT_THRESHOLD): PickRule<GhostPayload> {
  return {
    pick(payload, score, ctx) {
      if (payload.face === null) throw new Error("the ghost has no face to copy yet");
      if (!Number.isInteger(score) || score < 0 || score > 100) throw new Error("the score must be a whole number from 0 to 100");
      if (score >= threshold) {
        return { handover: true, drawn: { score, passed: true }, payload: { owner: ctx.participant, face: null, fails: 0 } };
      }
      const key = pointsKey(payload.owner);
      const current = ctx.app[key] ?? null;
      return {
        handover: false,
        drawn: { score, passed: false },
        payload: { ...payload, fails: payload.fails + 1 },
        appWrites: [{ key, expectRev: current?.rev ?? null, value: ((current?.value as number | undefined) ?? 0) + 1 }],
      };
    },
  };
}
