import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createContest, type Contest } from "../src/game/contest.ts";
import { memoryStorage } from "../src/game/storage.ts";
import type { ApiRequest } from "../src/http/api.ts";
import { handleHall, planHall } from "../src/http/hall-api.ts";
import { fakeClock } from "./support/world.ts";

const req = (method: string, path: string, query: string, body?: unknown): ApiRequest => ({ method, path, query: new URLSearchParams(query), body: async () => (body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body)) });
const runs = Number(process.env.PBT_RUNS ?? 100);

function server() {
  const clock = fakeClock();
  const made = new Map<string, Contest>();
  let woken = 0;
  const contestFor = (id: string): Contest => {
    woken++;
    let c = made.get(id);
    if (!c) made.set(id, (c = createContest({ storage: memoryStorage(), now: clock.now, id })));
    return c;
  };
  return { call: (r: ApiRequest) => handleHall(contestFor, r), woken: () => woken, clock, made };
}

describe("H7: the shape of a request (requirements 23.3, 23.36)", () => {
  it("a contest id that is not valid is refused with 400 before any object is reached", async () => {
    const s = server();
    for (const c of ["", "ABC", "a", "abcdefghijklm", "ab cd", "../x"]) {
      const r = await s.call(req("GET", "/api/hall/state", `c=${encodeURIComponent(c)}&me=ann`));
      expect(r.status).toBe(400);
    }
    expect((await s.call(req("GET", "/api/hall/state", "me=ann"))).status).toBe(400);
    expect(s.woken()).toBe(0);
  });

  it("any other key in a body is refused, with nothing woken: no score, no audio, no picture can ride along", async () => {
    const s = server();
    const extras = ["score", "audio", "pose", "joints", "image", "total", "belt", "text"];
    for (const route of ["join", "step", "beat", "leave", "start"]) {
      for (const extra of extras) {
        // a pose SCORE is the one number that rides on a heartbeat (23.23); every other key is refused
        if (route === "beat" && (extra === "pose" || extra === "joints")) continue;
        const base = route === "step" ? { me: "ann", key: "k1", kind: "skeleton" } : route === "join" ? { me: "ann", role: "seat" } : { me: "ann" };
        const r = await s.call(req("POST", `/api/hall/${route}`, "c=abcd1234", { ...base, [extra]: 1 }));
        expect(r.status).toBe(400);
      }
    }
    expect(s.woken()).toBe(0);
  });

  it("a bad value is refused: a bad id, a bad kind, a place out of range, a long name, a body that is not JSON", async () => {
    const s = server();
    const bad: [string, unknown][] = [
      ["step", { me: "a.b", key: "k", kind: "skeleton" }],
      ["step", { me: "ann", key: "k", kind: "dragon" }],
      ["step", { me: "ann", key: "k", kind: "mummy", place: 5 }],
      ["step", { me: "ann", key: "k", kind: "mummy", place: 1.5 }],
      ["step", { me: "ann", key: "k", kind: "mummy", name: "x".repeat(81) }],
      ["step", { me: "ann", key: "k", kind: "mummy", simulated: "yes" }],
      ["join", { me: "ann", role: "judge" }],
      ["beat", { me: "" }],
      ["leave", "not json"],
    ];
    for (const [route, body] of bad) expect((await s.call(req("POST", `/api/hall/${route}`, "c=abcd1234", body))).status).toBe(400);
    expect(s.woken()).toBe(0);
  });

  it("any body at all gets an answer and never throws", async () => {
    const s = server();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("join", "step", "beat", "leave", "nope"), fc.jsonValue(), async (route, body) => {
        const r = await s.call(req("POST", `/api/hall/${route}`, "c=abcd1234", body as never));
        expect([200, 400, 404, 409, 503]).toContain(r.status);
      }),
      { numRuns: runs },
    );
  });

  it("an unknown route is 404, and a GET of a POST route is 404", async () => {
    const s = server();
    expect((await s.call(req("POST", "/api/hall/nope", "c=abcd1234", { me: "ann" }))).status).toBe(404);
    expect((await s.call(req("GET", "/api/hall/step", "c=abcd1234&me=ann"))).status).toBe(404);
  });

  it("the plan names the contest, so the Worker wakes the object of that contest only", async () => {
    const p = await planHall(req("GET", "/api/hall/state", "c=abcd1234&me=ann"));
    expect("contest" in p && p.contest).toBe("abcd1234");
  });
});

describe("a whole visit through the request logic", () => {
  it("a seat joins, an athlete steps on, both see the same five with the house entrants labelled", async () => {
    const s = server();
    const q = "c=abcd1234";
    expect((await s.call(req("POST", "/api/hall/join", q, { me: "bob", role: "seat", name: "Bob" }))).status).toBe(200);
    const step = await s.call(req("POST", "/api/hall/step", q, { me: "ann", key: "k1", kind: "werewolf", name: "Ann", place: 2, simulated: true }));
    expect(step.body).toMatchObject({ result: "placed", place: 2 });
    const a = (await s.call(req("GET", "/api/hall/state", `${q}&me=ann`))).body as { places: { house: boolean; mine: boolean; name: string; kind: string }[] };
    const b = (await s.call(req("GET", "/api/hall/state", `${q}&me=bob`))).body as { places: { house: boolean; mine: boolean; name: string; kind: string }[]; audience: { name: string }[] };
    expect(a.places.map((p) => [p.house, p.name, p.kind])).toEqual(b.places.map((p) => [p.house, p.name, p.kind]));
    expect(b.places.filter((p) => !p.house).map((p) => p.name)).toEqual(["Ann"]);
    expect(b.places[2]!.kind).toBe("werewolf");
    expect(a.places[2]!.mine).toBe(true);
    expect(b.places[2]!.mine).toBe(false);
    expect(b.audience.map((x) => x.name)).toEqual(["Bob"]);
    // what a page is told never holds an id
    expect(JSON.stringify(b)).not.toContain('"ann"');
  });
});
