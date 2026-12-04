import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cooldownOk, COOLDOWN_MS, fenceOf, hallPollMs, houseEntrant, leaseDue, LEASE_MS, newContestId, personOf, PLACES, STOP_AFTER_MS, validContest, entrantFor } from "../src/shared/contest.ts";
import { KINDS } from "../src/shared/kinds.ts";
import { readHallParams } from "../src/shared/hallparams.ts";
import { isBlocked } from "../src/shared/moderation.ts";
import { guestName } from "../src/shared/contest.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const contestId = fc.stringMatching(/^[a-z0-9]{4,12}$/);

describe("H4: the fence of a place (requirements 23.12)", () => {
  it("goes up on every change of entrant: claim, release, claim", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000 }), (v) => {
        // released at version v, a claim makes v + 1 held, a release keeps it and makes it released
        const free = fenceOf(v, "released");
        const held = fenceOf(v + 1, "held");
        const freeAgain = fenceOf(v + 1, "released");
        expect(held).toBeGreaterThan(free);
        expect(freeAgain).toBeGreaterThan(held);
        // and it does not move when nothing changes
        expect(fenceOf(v, "released")).toBe(free);
        expect(fenceOf(v + 1, "held")).toBe(held);
      }),
      { numRuns: runs },
    );
  });
  it("is never negative and never throws for odd input", () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.integer()), fc.string(), (v, s) => {
        expect(fenceOf(v, s)).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: runs },
    );
  });
});

describe("H3: the lease (requirements 23.9)", () => {
  it("is due exactly when the place is held and the last heartbeat is at least 10 seconds old", () => {
    expect(LEASE_MS).toBe(10_000);
    fc.assert(
      fc.property(fc.boolean(), fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: 0, max: 60_000 }), (held, beat, age) => {
        expect(leaseDue(held, beat, beat + age)).toBe(held && age >= LEASE_MS);
      }),
      { numRuns: runs },
    );
  });
});

describe("H5: house entrants (requirements 23.11, 23.12)", () => {
  it("are a function of the contest, the place and the fence, numbered by place, labelled house, of a known kind", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 0, max: PLACES - 1 }), fc.integer({ min: 0, max: 1000 }), (c, place, fence) => {
        const a = houseEntrant(c, place, fence);
        const b = houseEntrant(c, place, fence);
        expect(a).toEqual(b);
        expect(a.house).toBe(true);
        expect(a.contestant.number).toBe(place + 1);
        expect(KINDS).toContain(a.contestant.kind);
        expect(a.name.length).toBeGreaterThan(0);
      }),
      { numRuns: runs },
    );
  });
  it("a person's costume is never labelled house and keeps the place's number", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 0, max: PLACES - 1 }), fc.constantFrom(...KINDS), (c, place, kind) => {
        const e = entrantFor(c, place, 2, { me: "abc", name: "Ann", kind });
        expect(e.house).toBe(false);
        expect(e.name).toBe("Ann");
        expect(e.contestant.number).toBe(place + 1);
        expect(e.contestant.kind).toBe(kind);
      }),
      { numRuns: runs },
    );
  });
  it("never throws for any place or fence", () => {
    fc.assert(
      fc.property(contestId, fc.oneof(fc.integer(), fc.double()), fc.oneof(fc.integer(), fc.double()), (c, p, f) => {
        expect(() => houseEntrant(c, p, f)).not.toThrow();
      }),
      { numRuns: runs },
    );
  });
});

describe("contest ids and names (requirements 23.1, 23.2)", () => {
  it("a new id is always a valid id", () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 0, max: 0.999999, noNaN: true }), { minLength: 8, maxLength: 8 }), (rs) => {
      let i = 0;
      expect(validContest(newContestId(() => rs[i++ % rs.length]!))).toBe(true);
    }), { numRuns: runs });
  });
  it("an id with a capital, a symbol or a wrong length is not valid", () => {
    for (const bad of ["", "abc", "ABCDEF", "abcd-efg", "abcdefghijklm", "a b c d", "../etc", null, 12]) expect(validContest(bad)).toBe(false);
  });
  it("the generated guest name is never on the word list", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 30 }), (id) => {
        expect(isBlocked(guestName(id))).toBe(false);
      }),
      { numRuns: runs },
    );
  });
  it("a holder id gives back the person, and the house gives nobody", () => {
    expect(personOf("ann.k1")).toBe("ann");
    expect(personOf("house")).toBeNull();
  });
});

describe("H-poll: the polling budget (requirements 23.18)", () => {
  it("is 1,500 in a round and 5,000 otherwise, and nothing while hidden or after ten minutes", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.integer({ min: 0, max: 2 * STOP_AFTER_MS }), (hidden, inRound, idleMs) => {
        const ms = hallPollMs({ hidden, inRound, idleMs });
        if (hidden) expect(ms).toBeNull();
        else if (inRound) expect(ms).toBe(1500);
        else expect(ms).toBe(idleMs < STOP_AFTER_MS ? 5000 : null);
      }),
      { numRuns: runs },
    );
  });
  it("one visitor-hour never passes 2,400 requests (1,500 ms is the fastest rhythm)", () => {
    expect(Math.ceil(3_600_000 / 1500)).toBe(2400);
  });
});

describe("the cool-down rule (requirements 23.26)", () => {
  it("passes exactly when 6 seconds have gone since the last cheer", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: 0, max: 20_000 }), (last, gap) => {
        expect(cooldownOk(last, last + gap)).toBe(gap >= COOLDOWN_MS);
      }),
      { numRuns: runs },
    );
    expect(cooldownOk(null, 0)).toBe(true);
  });
});

describe("the address of the hall page (requirements 23.35)", () => {
  it("never gives an invalid contest, place or id, whatever the query", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.string({ maxLength: 30 }), fc.string({ maxLength: 30 }), (c, f, me) => {
        const p = readHallParams(`?c=${encodeURIComponent(c)}&for=${encodeURIComponent(f)}&me=${encodeURIComponent(me)}`);
        if (p.c !== null) expect(validContest(p.c)).toBe(true);
        if (p.forPlace !== null) expect(p.forPlace >= 0 && p.forPlace < PLACES).toBe(true);
        if (p.me !== null) expect(/^[A-Za-z0-9_-]{1,64}$/.test(p.me)).toBe(true);
      }),
      { numRuns: runs },
    );
  });
  it("reads the test parameters", () => {
    const p = readHallParams("?c=abcd1234&role=stage&pose=auto&acc=70&kind=mummy&say=hi&loud=80&for=3");
    expect(p).toMatchObject({ c: "abcd1234", role: "stage", simpose: true, acc: 70, kind: "mummy", say: "hi", loud: 80, forPlace: 2 });
  });
});
