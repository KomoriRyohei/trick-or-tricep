import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cast } from "../src/copy/cast.ts";
import { contestantAt, contestantFor, findPickup, judgeFacts, numberWords, smugFor, type Contestant } from "../src/shared/contestant.ts";
import { isBlocked } from "../src/shared/moderation.ts";
import { POSES, SET_MS, setIndexAt } from "../src/shared/poses.ts";
import { QUIRK_IDS, QUIRK_ZONES, ZONES, quirkOf } from "../src/shared/quirks.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const clean = (text: string): void => {
  expect(text.length, text).toBeGreaterThan(0);
  expect(isBlocked(text), text).toBe(false);
  expect(text, text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text, text).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff]/);
};

describe("P37: the cast is made from the clock", () => {
  it("is deterministic and well formed for any arena and set", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.nat({ max: 5_000_000 }), (arena, set) => {
        const a = contestantFor(arena, set);
        expect(a).toEqual(contestantFor(arena, set));
        expect(Number.isInteger(a.number) && a.number >= 1 && a.number <= 99).toBe(true);
        expect([2, 3]).toContain(a.quirks.length);
        expect(new Set(a.quirks).size).toBe(a.quirks.length);
        expect(new Set(a.quirks.map((q) => quirkOf(q).zone)).size).toBe(a.quirks.length);
        clean(a.name);
        clean(a.death);
        expect(["pinned", "held"]).toContain(a.card);
        expect(a.prop === null || ["shaker", "towel", "oil", "canopic"].includes(a.prop)).toBe(true);
        expect(a.prop === null || a.prop !== "canopic" || a.kind === "mummy").toBe(true);
        for (const pose of POSES) clean(smugFor(a, pose.id));
      }),
      { numRuns: runs },
    );
  });

  it("never uses a text that is on the word list, whichever parts the generator joins", () => {
    const names: string[] = [];
    for (const t of cast.titles) for (const n of cast.nicks) for (const p of cast.places) names.push(`${t} ${n} of ${p}`);
    for (const g of cast.given) for (const b of cast.bones) for (const s of cast.surnames) names.push(`${g} 'The ${b}' ${s}`);
    for (const t of cast.titles) for (const g of cast.given) for (const s of cast.surnames) names.push(`${t} ${g} ${s}`);
    for (const name of names) clean(name);
    for (const line of cast.deaths) clean(line);
    for (const lines of Object.values(cast.smug)) for (const line of lines) clean(line);
    for (const line of Object.values(cast.misread)) clean(line);
    for (const p of Object.values(cast.props)) {
      clean(p.plain);
      clean(p.still);
    }
    for (const id of QUIRK_IDS) {
      const q = quirkOf(id);
      clean(q.plain);
      for (const w of q.words) clean(w);
    }
  });

  it("covers every number from 1 to 99 and every quirk over enough sets", () => {
    const numbers = new Set<number>();
    const quirks = new Set<string>();
    for (let set = 0; set < 4000; set++) {
      const c = contestantFor("world", set);
      numbers.add(c.number);
      for (const q of c.quirks) quirks.add(q);
    }
    expect(numbers.size).toBe(99);
    // the skeleton's sixteen all turn up (the other kinds' quirks are covered in monsters.pbt.test.ts)
    for (const q of QUIRK_IDS) expect(quirks.has(q), q).toBe(true);
  });
});

describe("P38: the set clock", () => {
  it("is a function of the arena and floor(t / 64000), the same for two viewers, and changes exactly at set boundaries", () => {
    expect(SET_MS).toBe(64_000);
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.double({ min: 0, max: 1e10, noNaN: true }), (arena, t) => {
        const c = contestantAt(arena, t);
        expect(c).toEqual(contestantFor(arena, Math.floor(t / SET_MS)));
        expect(contestantAt(arena, t)).toEqual(c);
        const start = Math.floor(t / SET_MS) * SET_MS;
        expect(contestantAt(arena, start)).toEqual(c);
        expect(contestantAt(arena, start + SET_MS - 1)).toEqual(c);
        const next = contestantAt(arena, start + SET_MS);
        expect(next.set).toBe(c.set + 1);
        expect(next.seed).not.toBe(c.seed);
      }),
      { numRuns: runs },
    );
  });

  it("counts a time that is not a finite number, or is negative, as 0", () => {
    for (const t of [-5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(setIndexAt(t)).toBe(0);
      expect(contestantAt("world", t)).toEqual(contestantFor("world", 0));
    }
  });

  it("starts a new set together with the first pose of the list", () => {
    expect(POSES.length * 8000).toBe(SET_MS);
  });
});

describe("P39: the catalogue", () => {
  it("has at least 14 quirks, each with a zone, a plain text and keywords, and no caption", () => {
    expect(QUIRK_IDS.length).toBeGreaterThanOrEqual(14);
    expect(Object.keys(cast.quirks).sort()).toEqual([...QUIRK_IDS].sort());
    for (const id of QUIRK_IDS) {
      const q = quirkOf(id);
      expect(ZONES).toContain(q.zone);
      expect(q.plain.length).toBeGreaterThan(0);
      expect(q.plain.length).toBeLessThanOrEqual(48);
      expect(q.words.length).toBeGreaterThan(0);
    }
    for (const zone of ZONES) expect(QUIRK_IDS.filter((id) => QUIRK_ZONES[id] === zone).length).toBeGreaterThan(0);
  });

  it("has at least three smug lines for every pose, and a stable choice per contestant", () => {
    for (const pose of POSES) expect(cast.smug[pose.id]!.length, pose.id).toBeGreaterThanOrEqual(3);
    fc.assert(
      fc.property(fc.nat({ max: 5000 }), fc.constantFrom(...POSES), (voice, pose) => {
        const line = smugFor({ voice }, pose.id);
        expect(cast.smug[pose.id]).toContain(line);
        expect(smugFor({ voice }, pose.id)).toBe(line);
      }),
      { numRuns: runs },
    );
    expect(cast.smug["side-chest"]).toContain("Check the side view.");
    expect(cast.smug["side-triceps"]).toContain("I am still here.");
  });

  it("gives the judge short plain facts", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }), fc.nat({ max: 100000 }), fc.constantFrom(...POSES), (arena, set, pose) => {
        const c = contestantFor(arena, set);
        const f = judgeFacts(c, pose.id);
        expect(f.number).toBe(c.number);
        expect(f.quirks).toEqual(c.quirks.map((q) => quirkOf(q).plain));
        expect(f.smug).toBe(smugFor(c, pose.id));
      }),
      { numRuns: runs },
    );
  });
});

describe("picking up the contestant", () => {
  it("finds the number as digits, or as words after number, entry or contestant, and not in 'no one'", () => {
    const c = { number: 13, quirks: [] as never[] };
    expect(findPickup("number 13 your ribs are a harp", c).number).toBe(true);
    expect(findPickup("number thirteen you rattle", c).number).toBe(true);
    expect(findPickup("thirteen of you", c).number).toBe(false);
    expect(findPickup("130 ribs", c).number).toBe(false);
    expect(findPickup("no one can see you", { number: 1, quirks: [] }).number).toBe(false);
    expect(findPickup("entry twenty-one hollow", { number: 21, quirks: [] }).number).toBe(true);
    expect(numberWords(40)).toEqual(["forty"]);
    expect(numberWords(7)).toEqual(["seven"]);
  });

  it("finds a quirk by one of its words, whole words only", () => {
    const c: Pick<Contestant, "number" | "quirks"> = { number: 5, quirks: ["taped-skull"] };
    expect(findPickup("nice tape job on the skull", c).quirk).toBe("taped-skull");
    expect(findPickup("tapestry of ribs", c).quirk).toBeNull();
    expect(findPickup("hello", c)).toEqual({ number: false, quirk: null });
  });
});
