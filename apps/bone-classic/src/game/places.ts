import { createBatonKit, type BatonStore, type Outcome } from "@one-baton/kit";
import { fenceOf, PLACES, personOf, validPlace } from "../shared/contest.ts";

/**
 * The five places of a contest (requirements 23.5 to 23.12): five kit batons, `place:0` to `place:4`, `policy: "queue"`, made with
 * the kit's public operations only. A token is born held by `house` and let go at once, so it starts `released`: "released" means
 * the house fills the place.
 *
 * A person holds a place as the participant `<me>.<key>` (the key of the claim), never as `<me>`: after a release the kit keeps the
 * last holder on record, and a claim by that same participant would answer `already-holding`. A fresh id per claim makes a person who
 * stepped off take a place again like anyone else.
 *
 * A claim that loses a race is queued by the kit. It is never allowed to receive the place: every look settles first, and a place that
 * the kit handed on as `delivered` (to a waiter nobody asked for) is passed on at once until it is released.
 */
const HOUSE = "house";
const MAX_RETRIES = 64;
const MAX_SETTLE = PLACES + 8;
export const tokenOf = (place: number): string => `place:${place}`;

export interface PlaceView {
  place: number;
  /** The kit's holder on record (`house`, or `<me>.<key>` also after a release). */
  holder: string;
  status: string;
  version: number;
  /** Changes whenever the entrant changes (23.12). */
  fence: number;
  /** True when the house fills the place. */
  free: boolean;
  /** The person who holds it now, or null. */
  person: string | null;
}

export type ClaimAnswer = { result: "placed"; fence: number } | { result: "taken" } | { error: "bad-input" | "key-reused" | "busy" };

const unexpected = (o: Outcome): Error => new Error(`unexpected outcome from the kit: ${JSON.stringify(o)}`);

export function createPlaces(options: { store: BatonStore; now: () => number }) {
  const { store, now } = options;
  const kit = createBatonKit<Record<string, never>>({ store, now, config: { policy: "queue", maxRetries: MAX_RETRIES } });

  async function read(place: number): Promise<PlaceView> {
    const loaded = await store.load(tokenOf(place));
    if (!loaded) throw new Error(`place ${place} does not exist yet`);
    const s = loaded.state;
    const held = s.status === "held";
    return { place, holder: s.holder, status: s.status, version: s.version, fence: fenceOf(s.version, s.status), free: !held, person: held ? personOf(s.holder) : null };
  }

  /** A place the kit handed on as `delivered` goes on until it is released or held by a real claim (never by a loser of a race). */
  async function settle(place: number): Promise<void> {
    for (let i = 0; i < MAX_SETTLE; i++) {
      const v = await read(place);
      if (v.status !== "delivered") return;
      await kit.pass(tokenOf(place), { from: v.holder, idempotencyKey: `~settle:${v.version}` });
    }
  }

  return {
    async ensure(): Promise<void> {
      for (let p = 0; p < PLACES; p++) {
        const state = await kit.createToken({ tokenId: tokenOf(p), firstHolder: HOUSE, payload: {} });
        if (state.version === 0 && state.holder === HOUSE && state.status === "held") await kit.pass(tokenOf(p), { from: HOUSE, idempotencyKey: "~init" });
      }
    },

    /** The place as it is now, after any stray hand-over has been passed on. */
    async view(place: number): Promise<PlaceView> {
      if (!validPlace(place)) throw new RangeError("no such place");
      await settle(place);
      return read(place);
    },

    async views(): Promise<PlaceView[]> {
      const all: PlaceView[] = [];
      for (let p = 0; p < PLACES; p++) all.push(await this.view(p));
      return all;
    },

    /** Take a place for `me` with `key`. `placed` only if the kit's answer is true now: this participant holds it. */
    async claim(place: number, me: string, key: string): Promise<ClaimAnswer> {
      if (!validPlace(place)) return { error: "bad-input" };
      const participant = `${me}.${key}`;
      const out = await kit.claim(tokenOf(place), { participant, idempotencyKey: `claim:${me}:${key}` });
      if ("error" in out) {
        if (out.error === "IDEMPOTENCY_MISMATCH") return { error: "key-reused" };
        if (out.error === "CONTENDED") return { error: "busy" };
        if (out.error === "INVALID_INPUT") return { error: "bad-input" };
        throw unexpected(out);
      }
      await settle(place);
      const v = await read(place);
      // `received` and `already-holding` are what the kit recorded; the answer is judged against the place as it is now.
      if ((out.result === "received" || out.result === "already-holding") && v.holder === participant && v.status === "held") return { result: "placed", fence: v.fence };
      if (out.result === "queued" || out.result === "received" || out.result === "already-holding") return { result: "taken" };
      throw unexpected(out);
    },

    /** The holder on record lets go (a leave, or the lease ran out). The key names the version, so a second call changes nothing. */
    async release(place: number, why: "leave" | "lease"): Promise<boolean> {
      const v = await this.view(place);
      if (v.status !== "held") return false;
      const out = await kit.pass(tokenOf(place), { from: v.holder, idempotencyKey: `~${why}:${v.version}` });
      if ("error" in out) return false;
      await settle(place);
      return true;
    },
  };
}

export type Places = ReturnType<typeof createPlaces>;
