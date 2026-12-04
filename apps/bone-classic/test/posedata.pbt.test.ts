import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createContest } from "../src/game/contest.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { handleHall } from "../src/http/hall-api.ts";
import { ASPECT, neutralJoints } from "../src/shared/figure.ts";
import { fromWire, parsePose, POINTS, POSE_GAP_MS, poseRateOk, toWire, type WirePose } from "../src/shared/posedata.ts";
import { REST, simulatedLandmarks } from "../src/shared/simpose.ts";
import { figureFromLandmarks } from "../src/shared/figure.ts";
import { fakeClock } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 150);
const wire = (v = 50): WirePose => ({ pts: Array.from({ length: POINTS * 2 }, () => v), tilt: 0 });

describe("H13: pose data is bounded, clamped and nothing else (requirements 23.31)", () => {
  it("parsePose gives null or exactly 24 integers in 0..100 and a tilt in -40..40, for any value at all", () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        const p = parsePose(v);
        if (p !== null) {
          expect(p.pts).toHaveLength(POINTS * 2);
          for (const n of p.pts) expect(Number.isInteger(n) && n >= 0 && n <= 100).toBe(true);
          expect(Number.isInteger(p.tilt) && p.tilt >= -40 && p.tilt <= 40).toBe(true);
          expect(Object.keys(p).sort()).toEqual(["pts", "tilt"]);
        }
      }),
      { numRuns: runs },
    );
  });
  it("clamps wild numbers instead of refusing them, and drops a wrong shape", () => {
    expect(parsePose({ pts: Array(24).fill(1e9), tilt: -99 })).toEqual({ pts: Array(24).fill(100), tilt: -40 });
    expect(parsePose({ pts: Array(24).fill(-5), tilt: 3.4 })).toEqual({ pts: Array(24).fill(0), tilt: 3 });
    for (const bad of [null, [], "x", { pts: Array(23).fill(1), tilt: 0 }, { pts: Array(25).fill(1), tilt: 0 }, { pts: Array(24).fill(1) }, { pts: Array(24).fill(1), tilt: 0, extra: 1 }, { pts: Array(24).fill("1"), tilt: 0 }, { pts: [...Array(23).fill(1), NaN], tilt: 0 }]) {
      expect(parsePose(bad)).toBeNull();
    }
  });
  it("what the page makes is what the server accepts, and drawing it is always safe", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 100, noNaN: true }), fc.integer({ min: 0, max: 100 }), (acc, pct) => {
        const j = figureFromLandmarks(simulatedLandmarks(pct > 50 ? "front-double-biceps" : REST, acc), neutralJoints()).joints;
        const w = toWire(j);
        expect(parsePose(w)).toEqual(w);
        const back = fromWire(w);
        for (const k of ["sh", "el", "wr", "hip", "kn", "an"] as const) for (const p of back[k]) expect(Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= ASPECT && p.y >= 0 && p.y <= 1).toBe(true);
      }),
      { numRuns: runs },
    );
  });
  it("the rate: at most twice a second", () => {
    expect(POSE_GAP_MS).toBe(500);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: 0, max: 2000 }), (last, gap) => {
        expect(poseRateOk(last, last + gap)).toBe(gap >= 500);
      }),
      { numRuns: runs },
    );
    expect(poseRateOk(null, 0)).toBe(true);
  });
});

describe("H13: the relay holds the latest pose of each place, and forgets it (requirements 23.31)", () => {
  async function hall() {
    const clock = fakeClock();
    const contest = createContest({ storage: memoryStorage(), now: clock.now, id: "abcd1234" });
    await contest.step({ me: "ann", key: "ka", kind: "skeleton", place: 0 });
    return { contest, clock };
  }
  type Pl = { place: number; pose: WirePose | null }[];
  const poses = async (c: Awaited<ReturnType<typeof hall>>["contest"]): Promise<Pl> => ((await c.state({ me: "bob" })).body as { places: Pl }).places;

  it("a seat sees the latest pose of a place, and nothing for the house or for someone with no camera", async () => {
    const { contest, clock } = await hall();
    expect((await poses(contest)).every((p) => p.pose === null)).toBe(true);
    await contest.beat({ me: "ann", joints: wire(20) });
    clock.advance(600);
    await contest.beat({ me: "ann", joints: wire(70) });
    const p = await poses(contest);
    expect(p[0]!.pose).toEqual(wire(70));
    expect(p.slice(1).every((x) => x.pose === null)).toBe(true);
  });

  it("a post that comes too soon is dropped, not an error: the earlier pose stays", async () => {
    const { contest, clock } = await hall();
    expect((await contest.beat({ me: "ann", joints: wire(20) })).status).toBe(200);
    clock.advance(100);
    const r = await contest.beat({ me: "ann", joints: wire(90) });
    expect(r.status).toBe(200);
    expect((await poses(contest))[0]!.pose).toEqual(wire(20));
  });

  it("is forgotten when the place is freed: by leaving, and by the lease", async () => {
    const { contest, clock } = await hall();
    await contest.beat({ me: "ann", joints: wire(40) });
    await contest.leave({ me: "ann" });
    expect((await poses(contest))[0]!.pose).toBeNull();
    await contest.step({ me: "ann", key: "kb", kind: "skeleton", place: 0 });
    expect((await poses(contest))[0]!.pose).toBeNull();
    await contest.beat({ me: "ann", joints: wire(40) });
    clock.advance(11_000);
    expect((await poses(contest))[0]!.pose).toBeNull();
  });

  it("someone who holds no place cannot post a pose", async () => {
    const { contest } = await hall();
    await contest.beat({ me: "bob", joints: wire(10) });
    expect((await poses(contest)).every((p) => p.pose === null)).toBe(true);
  });
});

describe("H13: through the request logic (requirements 23.31, 23.36)", () => {
  it("a bad pose is dropped without an error and without a change; a good one is relayed; a picture key is refused", async () => {
    const clock = fakeClock();
    const made = new Map<string, ReturnType<typeof createContest>>();
    const call = (method: string, path: string, query: string, body?: unknown) =>
      handleHall((id) => made.get(id) ?? (made.set(id, createContest({ storage: memoryStorage(), now: clock.now, id })), made.get(id)!), { method, path, query: new URLSearchParams(query), body: async () => (body === undefined ? "" : JSON.stringify(body)) });
    await call("POST", "/api/hall/step", "c=abcd1234", { me: "ann", key: "k1", kind: "mummy", place: 0 });
    const bad = await call("POST", "/api/hall/beat", "c=abcd1234", { me: "ann", joints: { pts: [1, 2, 3], tilt: 0 } });
    expect(bad.status).toBe(200);
    expect((await call("POST", "/api/hall/beat", "c=abcd1234", { me: "ann", joints: wire(33) })).status).toBe(200);
    const s = (await call("GET", "/api/hall/state", "c=abcd1234&me=bob")).body as { places: { pose: WirePose | null }[] };
    expect(s.places[0]!.pose).toEqual(wire(33));
    for (const key of ["image", "frame", "video", "landmarks", "audio"]) expect((await call("POST", "/api/hall/beat", "c=abcd1234", { me: "ann", [key]: [1] })).status).toBe(400);
  });
});
