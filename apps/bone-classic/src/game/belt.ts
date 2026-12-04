import { createBatonKit, type BatonStore, type Outcome, type PickRule } from "@one-baton/kit";

/**
 * The championship belt: a kit baton with `policy: "pick"`. An attempt is a `pick`, and the app's rule is the whole game:
 * the belt moves only on a strictly higher score. The rule is pure (the kit calls it inside its decision), and what it returns,
 * the new holder and the hall entry, is committed in one transaction or not at all.
 *
 * The holder in the kit is `<seat>.<fence>`: one holder per hold, so a champion who beats their own score is a new holder
 * and the kit's rule "the holder does not pick from themselves" never gets in the way of a higher score.
 */
export const BELT = "belt";
export const HOUSE_NAME = "The house skeleton";
const MAX_READS = 6;

export interface BeltPayload {
  score: number;
  name: string;
  /** The shout of the champion, as it was cut for the judge. `null` for the house skeleton. Never a moderated shout. */
  shout: string | null;
  at: number;
  /** The champion's stable id (never sent to other visitors), to tell a visitor "this is you". */
  owner: string | null;
  /** The number of handovers so far (the hop version of the belt). */
  reign: number;
}

export interface Champion {
  name: string;
  score: number;
  shout: string | null;
  at: number;
}

export const champKey = (version: number): string => `champ:${version}`;

/** What one attempt carries to the rule. */
export interface Attempt {
  total: number;
  name: string;
  /** Null for a shout with no words or a moderated one: they never reach the belt or the hall. */
  shout: string | null;
  /** The participant's stable id. */
  owner: string;
  /** The whole answer the shouter will see. Kept as the kit's `drawn`, so a resend gets it again. */
  result: Record<string, unknown>;
  /**
   * Eligible for the belt (shared/eligible.ts, requirements 20.1). The arena always says it. A shout that is not eligible never
   * takes the belt and so never writes a hall entry, whatever its score. Left out, it counts as true: only for the unit tests of the rule.
   */
  eligible?: boolean;
}

/** The rule of the belt: an eligible shout with a strictly higher score takes it. Equal or lower changes nothing. A score that is not a number never wins. */
export function beltRule(attempt: Attempt): PickRule<BeltPayload> {
  return {
    pick(payload, _index, ctx) {
      const wins = attempt.eligible !== false && Number.isFinite(attempt.total) && attempt.total > payload.score;
      if (!wins) {
        return { handover: false, payload, drawn: { ...attempt.result, took: false, beltScore: payload.score } };
      }
      const reign = payload.reign + 1;
      const next: BeltPayload = { score: attempt.total, name: attempt.name, shout: attempt.shout, at: ctx.now, owner: attempt.owner, reign };
      const champion: Champion = { name: attempt.name, score: attempt.total, shout: attempt.shout, at: ctx.now };
      return {
        handover: true,
        payload: next,
        drawn: { ...attempt.result, took: true, beltScore: attempt.total, previous: payload.score },
        appWrites: [{ key: champKey(reign), expectRev: null, value: champion }],
      };
    },
  };
}

export type AttemptAnswer = { drawn: Record<string, unknown>; handover: boolean; fence: number | null } | { error: "busy" | "key-reused" | "bad-input" };

export function createBelt(options: { store: BatonStore; now: () => number }) {
  const { store, now } = options;
  const reader = createBatonKit<BeltPayload>({ store, now, config: { policy: "pick", rule: beltRule({ total: 0, name: "", shout: null, owner: "", result: {} }) } });

  async function ensure(): Promise<void> {
    const at = now();
    await reader.createToken({ tokenId: BELT, firstHolder: "house", payload: { score: 0, name: HOUSE_NAME, shout: null, at, owner: null, reign: 0 } });
  }

  return {
    ensure,

    async view(): Promise<BeltPayload & { version: number }> {
      const loaded = await store.load(BELT);
      if (!loaded) throw new Error("the belt does not exist yet");
      return { ...(loaded.state.payload as BeltPayload), version: loaded.state.version };
    },

    /** The last `limit` past champions (not the one wearing the belt), newest first. */
    async hall(limit = 20): Promise<Champion[]> {
      const loaded = await store.load(BELT);
      if (!loaded) return [];
      const current = loaded.state.version;
      const versions: number[] = [];
      for (let v = current - 1; v >= 1 && versions.length < limit; v--) versions.push(v);
      const rows = await store.getApp(versions.map(champKey));
      return versions.flatMap((v) => {
        const row = rows[champKey(v)];
        return row ? [row.value as Champion] : [];
      });
    },

    /** One attempt at the belt. Read, then pick conditioned on that read; a conflict reads again (at most 6 times). */
    async attempt(input: { seat: string; fence: number; key: string; attempt: Attempt }): Promise<AttemptAnswer> {
      const kit = createBatonKit<BeltPayload>({ store, now, config: { policy: "pick", rule: beltRule(input.attempt), maxRetries: 64 } });
      for (let i = 0; i < MAX_READS; i++) {
        const peek = await kit.peek(BELT);
        if (!peek) throw new Error("the belt does not exist yet");
        const out: Outcome = await kit.pick(BELT, { participant: `${input.seat}.${input.fence}`, index: 0, expectVersion: peek.rev, idempotencyKey: input.key });
        if ("error" in out) {
          if (out.error === "CONTENDED") continue;
          if (out.error === "IDEMPOTENCY_MISMATCH") return { error: "key-reused" };
          if (out.error === "INVALID_INPUT") return { error: "bad-input" };
          throw new Error(`unexpected error from the kit: ${out.error}`);
        }
        if (out.result !== "picked") throw new Error(`unexpected outcome from the kit: ${JSON.stringify(out)}`);
        return { drawn: out.drawn as Record<string, unknown>, handover: out.handover, fence: out.hop ? out.hop.version : null };
      }
      return { error: "busy" };
    },

    /** The answer recorded for this key, if the kit has one: the memory of a shout that was already judged. */
    async seen(key: string): Promise<Record<string, unknown> | null> {
      const row = await store.getIdempotency(BELT, key);
      if (!row || !("drawn" in row.outcome)) return null;
      return row.outcome.drawn as Record<string, unknown>;
    },
  };
}

export type Belt = ReturnType<typeof createBelt>;
