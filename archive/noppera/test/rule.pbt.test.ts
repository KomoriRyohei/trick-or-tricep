import { createBatonKit, faultyStore, InjectedCrash, memoryStore, type BatonStore, type Fault } from "@one-baton/kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { encodePose, POSE_BYTES, CHANNELS } from "../src/face/pose.ts";
import { sliderPose, sliderView } from "../src/face/sliders.ts";
import { createGame } from "../src/game/game.ts";
import { ARRANGE_MS, MAX_TRIES, type Face, type GhostPayload } from "../src/game/rule.ts";

const numRuns = Number(process.env.PBT_RUNS ?? 200);
const G = "ghost";
const PEOPLE = ["a", "b", "c", "d", "e"] as const;
const person = fc.constantFrom(...PEOPLE);
const blank = new Uint8Array(POSE_BYTES);

/** Three clearly different faces that sliders can make exactly, and one only a camera can make. */
const FACES = [
  sliderPose({ jaw: 0.9, brow: 0.8, eye: 0.7 }),
  sliderPose({ smile: -0.9, brow: -0.8, lips: 0.7 }),
  sliderPose({ lips: -0.9, eye: -0.8, turn: 0.7 }),
];
const camOnly = (() => {
  const p = new Uint8Array(POSE_BYTES);
  for (const name of ["headLeanLeft", "cheekPuff", "mouthLeft", "jawLeft"]) p[CHANNELS.indexOf(name)] = 220;
  return p;
})();
const face = (pose: Uint8Array, src: "cam" | "slider" = "cam"): Face => ({ t: encodePose(pose), src });
/** What is actually stored on the token, not what the game chooses to show. */
const stored = async (store: BatonStore) => (await createBatonKit<GhostPayload>({ store, config: { policy: "pick" } }).peek(G))!.payload;

type Step =
  | { t: "try"; p: string; good: boolean; src: "cam" | "slider" }
  | { t: "wear"; p: string; which: number }
  | { t: "tick"; ms: number };
const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 7, arbitrary: fc.record({ t: fc.constant("try" as const), p: person, good: fc.boolean().map((b) => b && Math.random() < 2), src: fc.constantFrom("cam" as const, "slider" as const) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("wear" as const), p: person, which: fc.integer({ min: 0, max: 4 }) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("tick" as const), ms: fc.integer({ min: 0, max: ARRANGE_MS * 1.2 }) }) },
);
/** Mostly failures, so that people do run out of tries. */
const mostlyBad = (s: Step, roll: number): Step => (s.t === "try" ? { ...s, good: s.good && roll < 0.3 } : s);

/** The game as a few plain fields, with none of the kit's machinery. */
class Model {
  owner = "seed";
  reign = 1;
  phase: "open" | "arranging" = "open";
  arrangeBy: number | null = null;
  target: Uint8Array | null = FACES[0]!;
  provisional: Uint8Array | null = null;
  tries = new Map<string, number>();
  turned = new Map<number, number>();
  holders = 1;
  face(now: number) {
    return this.phase === "open" ? this.target : this.arrangeBy !== null && now >= this.arrangeBy ? this.provisional : null;
  }
}

describe("three tries per holder, and a point for every challenger turned away", () => {
  it("any sequence of tries, lent faces and waiting matches the simple model", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(step, fc.double({ min: 0, max: 1, noNaN: true })), { maxLength: 60 }), async (raw) => {
        const steps = raw.map(([s, roll]) => mostlyBad(s, roll));
        const store = memoryStore();
        let clock = 1_000_000;
        const game = createGame({ store, now: () => clock, threshold: 60 });
        await game.start(G, "seed", null, face(FACES[0]!));
        const m = new Model();

        for (const [n, s] of steps.entries()) {
          clock += 1;
          if (s.t === "tick") {
            clock += s.ms;
            continue;
          }
          const before = { rev: (await game.view(G, "x"))!.rev, holders: await game.holders(G), shown: (await game.view(G, "x"))!.face };

          if (s.t === "wear") {
            const strong = s.which < FACES.length;
            const outcome = await game.wear(G, s.p, face(strong ? FACES[s.which]! : blank), `k${n}`);
            if (!strong) expect(outcome).toEqual({ ok: false, reason: "too-plain" });
            else if (s.p !== m.owner) expect(outcome).toEqual({ ok: false, reason: "not-holder" });
            else {
              expect(outcome).toEqual({ ok: true });
              m.phase = "open";
              m.arrangeBy = null;
              m.target = FACES[s.which]!;
              m.provisional = null;
            }
          } else {
            const target = m.face(clock);
            const key = `${m.reign}:${s.p}`;
            const used = m.tries.get(key) ?? 0;
            // A good try is an exact copy of what this kind of player has to match; a bad one is a blank face.
            const pose = !s.good || !target ? blank : s.src === "slider" ? sliderView(target) : target;
            const outcome = await game.attempt(G, s.p, { pose, src: s.src, name: null }, `k${n}`);
            const after = (await game.view(G, "x"))!;

            if (s.p === m.owner || !target || used >= MAX_TRIES) {
              // Refused: the holder, a ghost with no face yet, or a fourth try. Nothing at all is written.
              expect(outcome).toEqual({ ok: false, reason: s.p === m.owner ? "holder" : !target ? "no-face" : "no-tries" });
              expect(after.rev).toBe(before.rev);
            } else if (s.good) {
              expect(outcome).toMatchObject({ ok: true, result: { passed: true, score: 100 } });
              m.owner = s.p;
              m.reign++;
              m.phase = "arranging";
              m.arrangeBy = clock + ARRANGE_MS;
              m.target = null;
              m.provisional = pose;
              m.holders++;
              // The old face is gone at once, from storage too; until the deadline there is nothing to copy.
              expect(after.face).toBeNull();
              const kept = await stored(store);
              expect(kept.target).toBeNull();
              expect(kept.provisional).toEqual({ t: encodePose(pose), src: s.src });
            } else {
              expect(outcome).toMatchObject({ ok: true, result: { passed: false, triesLeft: MAX_TRIES - used - 1 } });
              m.tries.set(key, used + 1);
              if (used + 1 === MAX_TRIES) m.turned.set(m.reign, (m.turned.get(m.reign) ?? 0) + 1);
              // A failed try changes neither the holder nor the face.
              expect(await game.holders(G)).toBe(before.holders);
              expect(after.face).toEqual(before.shown);
            }
          }

          const view = (await game.view(G, s.p))!;
          expect(view.isHolder).toBe(s.p === m.owner);
          expect(view.reign).toBe(m.reign);
          expect(await game.holders(G)).toBe(m.holders);
          const shown = m.face(clock);
          expect(view.face?.t ?? null).toBe(shown ? encodePose(shown) : null);
          expect(view.triesLeft).toBe(MAX_TRIES - (m.tries.get(`${m.reign}:${s.p}`) ?? 0));
          // The holder's score is exactly the number of people who used all three tries and never made it.
          for (const r of view.reigns) expect(r.turnedAway).toBe(m.turned.get(r.reign) ?? 0);
          expect(view.reigns.filter((r) => r.to === null).length).toBe(1);
        }
      }),
      { numRuns },
    );
  });

  it("nobody can settle more than three tries against one holder, however the requests are sent", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(person, { minLength: 1, maxLength: 9 }), async (who) => {
        const store = memoryStore();
        const game = createGame({ store, now: () => 1000, threshold: 60 });
        await game.start(G, "seed", null, face(FACES[0]!));
        // Everything at once: the tries race each other.
        const outcomes = await Promise.all(who.map((p, n) => game.attempt(G, p, { pose: blank, src: "cam", name: null }, `k${n}`)));
        for (const p of PEOPLE) {
          const sent = who.filter((w) => w === p).length;
          const settled = outcomes.filter((o, n) => who[n] === p && o.ok).length;
          const refused = outcomes.filter((o, n) => who[n] === p && !o.ok && o.reason === "no-tries").length;
          expect(settled).toBe(Math.min(MAX_TRIES, sent));
          expect(refused).toBe(Math.max(0, sent - MAX_TRIES));
        }
        const view = (await game.view(G, "x"))!;
        expect(view.turnedAway).toBe(PEOPLE.filter((p) => who.filter((w) => w === p).length >= MAX_TRIES).length);
        expect(await game.holders(G)).toBe(1);
      }),
      { numRuns },
    );
  });

  it("a crash or a lost response never counts a try or a point twice", async () => {
    const fault = fc.constantFrom<Fault>("crashBeforeCommit", "crashAfterCommit", "spuriousConflict");
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(person, fc.array(fault, { maxLength: 2 })), { maxLength: 30 }), async (sends) => {
        const inner = memoryStore();
        let script: Fault[] = [];
        const game = createGame({ store: faultyStore(inner, () => script.shift() ?? null), now: () => 1000, threshold: 60 });
        await game.start(G, "seed", null, face(FACES[0]!));
        const failed = new Map<string, number>();
        for (const [n, [p, faults]] of sends.entries()) {
          script = [...faults];
          let outcome;
          for (let i = 0; i < 6 && !outcome; i++) {
            try {
              outcome = await game.attempt(G, p, { pose: blank, src: "cam", name: null }, `k${n}`);
            } catch (error) {
              if (!(error instanceof InjectedCrash)) throw error;
            }
          }
          script = [];
          if (outcome!.ok) failed.set(p, (failed.get(p) ?? 0) + 1);
          expect(failed.get(p) ?? 0).toBeLessThanOrEqual(MAX_TRIES);
          const view = (await createGame({ store: inner, now: () => 1000 }).view(G, p))!;
          expect(view.triesLeft).toBe(MAX_TRIES - (failed.get(p) ?? 0));
          expect(view.turnedAway).toBe([...failed.values()].filter((c) => c === MAX_TRIES).length);
        }
      }),
      { numRuns },
    );
  });

  it("when several people make it at the same moment, exactly one takes the ghost", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(person, { minLength: 2, maxLength: 5 }), async (who) => {
        const store = memoryStore();
        const game = createGame({ store, now: () => 1000, threshold: 60 });
        await game.start(G, "seed", null, face(FACES[0]!));
        const outcomes = await Promise.all(who.map((p) => game.attempt(G, p, { pose: FACES[0]!, src: "cam", name: null }, `k-${p}`)));
        expect(outcomes.filter((o) => o.ok && o.result.passed).length).toBe(1);
        expect(outcomes.filter((o) => !o.ok && o.reason === "no-face").length).toBe(who.length - 1);
        expect(await game.holders(G)).toBe(2);
        expect((await game.view(G, "x"))!.reigns.map((r) => r.turnedAway)).toEqual([0, 0]);
      }),
      { numRuns },
    );
  });
});

describe("a new holder who lends no face", () => {
  it("leaves the ghost blank for ten minutes, then it wears the face they took it with, never the old one", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: ARRANGE_MS * 2 }), fc.constantFrom("cam" as const, "slider" as const), async (waited, src) => {
        const store = memoryStore();
        let clock = 5000;
        const game = createGame({ store, now: () => clock, threshold: 60 });
        await game.start(G, "seed", null, face(FACES[0]!));
        const winning = src === "slider" ? sliderView(FACES[0]!) : FACES[0]!;
        expect(await game.attempt(G, "a", { pose: winning, src, name: null }, "steal")).toMatchObject({ ok: true, result: { passed: true } });
        clock += waited;
        const view = (await game.view(G, "b"))!;
        const copy = await game.attempt(G, "b", { pose: winning, src: "cam", name: null }, "next");
        if (waited < ARRANGE_MS) {
          expect(view.face).toBeNull();
          expect(view.arrangeInMs).toBe(ARRANGE_MS - waited);
          expect(copy).toEqual({ ok: false, reason: "no-face" });
          // Still not counted as a try.
          expect((await game.view(G, "b"))!.triesLeft).toBe(MAX_TRIES);
        } else {
          expect(view.face).toEqual({ t: encodePose(winning), src });
          expect(view.provisional).toBe(true);
          expect(copy).toMatchObject({ ok: true, result: { passed: true } });
        }
      }),
      { numRuns },
    );
  });

  it("can still lend a real face after the deadline, and that replaces the stand-in", async () => {
    const store = memoryStore();
    let clock = 5000;
    const game = createGame({ store, now: () => clock, threshold: 60 });
    await game.start(G, "seed", null, face(FACES[0]!));
    await game.attempt(G, "a", { pose: FACES[0]!, src: "cam", name: null }, "steal");
    clock += ARRANGE_MS + 1;
    expect(await game.wear(G, "a", face(FACES[1]!), "lend")).toEqual({ ok: true });
    const view = (await game.view(G, "b"))!;
    expect(view.face).toEqual(face(FACES[1]!));
    expect(view.provisional).toBe(false);
  });
});

describe("the previous holder's face", () => {
  it("is nowhere in storage once the ghost is taken, even when the winning copy looks different", async () => {
    const store = memoryStore();
    const game = createGame({ store, now: () => 1000, threshold: 60 });
    await game.start(G, "seed", null, face(FACES[0]!));
    // A copy that passes but is not byte-for-byte the target.
    const copy = Uint8Array.from(FACES[0]!, (v) => (v > 0 ? v - 10 : 0));
    expect(await game.attempt(G, "a", { pose: copy, src: "cam", name: null }, "k1")).toMatchObject({ ok: true, result: { passed: true } });
    const old = encodePose(FACES[0]!);
    expect(JSON.stringify(await stored(store))).not.toContain(old);
    const view = (await game.view(G, "seed"))!;
    expect(JSON.stringify([view.reigns, view.notices])).not.toContain(old);
  });
});

describe("notices", () => {
  it("tell the holder who was turned away, with their best score, and who took the ghost", async () => {
    const store = memoryStore();
    const game = createGame({ store, now: () => 1000, threshold: 60 });
    await game.start(G, "seed", "seed", face(FACES[0]!));
    for (const k of [1, 2, 3]) await game.attempt(G, "a", { pose: blank, src: "cam", name: "handle:1" }, `a${k}`);
    expect((await game.view(G, "seed"))!.notices).toMatchObject([{ kind: "turned", who: "handle:1", turnedAway: 1 }]);
    await game.attempt(G, "b", { pose: FACES[0]!, src: "cam", name: "handle:2" }, "b1");
    const notices = (await game.view(G, "seed"))!.notices;
    expect(notices[0]).toMatchObject({ kind: "stolen", who: "handle:2", score: 100, turnedAway: 1 });
    // No face numbers in a notice.
    expect(Object.keys(notices[0]!).sort()).toEqual(["at", "kind", "score", "turnedAway", "who"]);
  });
});

describe("a face made by hand", () => {
  it("has to score ten more than one made with a camera", async () => {
    const store = memoryStore();
    const game = createGame({ store, now: () => 1000, threshold: 60 });
    await game.start(G, "seed", null, face(FACES[0]!));
    // A copy with the jaw only a little short of the target: enough for a camera, not for sliders.
    let nearly: Uint8Array | null = null;
    for (let jaw = 0.9; jaw > 0 && !nearly; jaw -= 0.02) {
      const pose = sliderPose({ jaw, brow: 0.8, eye: 0.7 });
      const score = (await import("../src/face/match.ts")).matchScore(FACES[0]!, pose);
      if (score >= 60 && score < 70) nearly = pose;
    }
    expect(nearly).not.toBeNull();
    expect(await game.attempt(G, "a", { pose: nearly!, src: "slider", name: null }, "k1")).toMatchObject({ ok: true, result: { passed: false, limit: 70 } });
    expect(await game.attempt(G, "b", { pose: nearly!, src: "cam", name: null }, "k2")).toMatchObject({ ok: true, result: { passed: true, limit: 60 } });
  });

  it("is refused, without using a try, against a face sliders cannot express at all", async () => {
    const store = memoryStore();
    const game = createGame({ store, now: () => 1000, threshold: 60 });
    await game.start(G, "seed", null, face(camOnly));
    expect(await game.attempt(G, "a", { pose: blank, src: "slider", name: null }, "k1")).toEqual({ ok: false, reason: "cannot" });
    expect((await game.view(G, "a"))!.triesLeft).toBe(MAX_TRIES);
  });
});
