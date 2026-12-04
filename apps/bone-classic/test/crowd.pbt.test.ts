import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createContest } from "../src/game/contest.ts";
import { memoryStorage } from "../src/game/storage.ts";
import { crowdSvg, fanSvg, frontRowSvg, seatedSvg } from "../src/client/halldraw.ts";
import { KINDS } from "../src/shared/kinds.ts";
import { crowdOf, kindOfPerson, litSeats, MAX_SEATED, MONITOR_BOX, seatOfPerson, SEAT_ORDER, SEATS, touchesBox } from "../src/shared/scene.ts";
import { fakeClock } from "./support/world.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const contestId = fc.stringMatching(/^[a-z0-9]{4,12}$/);

describe("R5: the seated people whose favourite is the athlete's place are lit (requirements 25.8)", () => {
  const person = fc.record({ name: fc.string({ maxLength: 20 }), fav: fc.option(fc.integer({ min: 0, max: 4 }), { nil: null }) });
  it("are exactly the people whose favourite is that place, and nobody with no place", () => {
    fc.assert(
      fc.property(fc.array(person, { maxLength: 24 }), fc.option(fc.integer({ min: 0, max: 4 }), { nil: null }), (audience, place) => {
        const lit = litSeats(audience, place);
        if (place === null) expect(lit).toEqual([]);
        else {
          expect(lit).toEqual(audience.flatMap((a, i) => (a.fav === place ? [i] : [])));
          for (const i of lit) expect(audience[i]!.fav).toBe(place);
          for (let i = 0; i < audience.length; i++) if (!lit.includes(i)) expect(audience[i]!.fav).not.toBe(place);
        }
      }),
      { numRuns: runs },
    );
  });
});

describe("R6: the seats (requirements 25.5, 25.6)", () => {
  it("hold everybody the server lists, none under the stage monitor", () => {
    expect(SEATS.length).toBeGreaterThanOrEqual(MAX_SEATED);
    expect(SEAT_ORDER).toHaveLength(SEATS.length);
    expect(new Set(SEAT_ORDER).size).toBe(SEATS.length);
    for (const s of SEATS) expect(touchesBox(MONITOR_BOX, s.x, s.y)).toBe(false);
  });

  it("are different for different people, and a person's seat does not depend on how many are seated", () => {
    const seats = Array.from({ length: MAX_SEATED }, (_, i) => seatOfPerson(i));
    expect(new Set(seats).size).toBe(MAX_SEATED);
    for (const s of seats) expect(Number.isInteger(s) && s >= 0 && s < SEATS.length).toBe(true);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: MAX_SEATED - 1 }), fc.integer({ min: 0, max: MAX_SEATED - 1 }), (i, j) => {
        expect(seatOfPerson(i)).toBe(seatOfPerson(i));
        if (i !== j) expect(seatOfPerson(i)).not.toBe(seatOfPerson(j));
      }),
      { numRuns: runs },
    );
    // the first few sit in the front row, spread along it
    const front = SEATS.filter((s) => s.row === 3).length;
    expect(front).toBeGreaterThan(4);
    for (let i = 0; i < 4; i++) expect(SEATS[seatOfPerson(i)]!.row).toBe(3);
  });

  it("never put a crowd member where a person sits, fill every other seat once, and are a function of the contest and the seat alone", () => {
    fc.assert(
      fc.property(contestId, fc.integer({ min: 0, max: MAX_SEATED }), fc.integer({ min: 0, max: MAX_SEATED }), (c, n, m) => {
        const people = (k: number): number[] => Array.from({ length: k }, (_, i) => seatOfPerson(i));
        const a = crowdOf(c, people(n));
        expect(a.map((x) => x.seat).sort((x, y) => x - y)).toEqual(SEATS.map((_, i) => i).filter((i) => !people(n).includes(i)));
        for (const x of a) expect(people(n)).not.toContain(x.seat);
        expect(crowdOf(c, people(n))).toEqual(a);
        // the same seat in the same contest holds the same fan or light however many people are seated
        const b = crowdOf(c, people(m));
        for (const x of a) {
          const y = b.find((z) => z.seat === x.seat);
          if (y) expect(y).toEqual(x);
        }
      }),
      { numRuns: runs },
    );
  });

  it("hold a fan or a phone light in some seats, and not in all, and differ from contest to contest", () => {
    const crowd = crowdOf("abcd1234", []);
    expect(crowd.some((x) => x.fan)).toBe(true);
    expect(crowd.some((x) => x.light)).toBe(true);
    expect(crowd.some((x) => !x.fan && !x.light)).toBe(true);
    const keys = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(crowdOf(`contest${i}`, []))));
    expect(keys.size).toBeGreaterThan(8);
  });

  it("make a person a small costume character of one of at least four kinds, from the name alone", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(kindOfPerson(`Guest ${i}`));
    expect(seen.size).toBeGreaterThanOrEqual(4);
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (name) => {
        expect(KINDS).toContain(kindOfPerson(name));
        expect(kindOfPerson(name)).toBe(kindOfPerson(name));
      }),
      { numRuns: runs },
    );
  });
});

describe("the favourite and the seat on the server (requirements 25.6, 25.7)", () => {
  type Audience = { name: string; fav: number | null; seat: number }[];
  async function hall() {
    const clock = fakeClock();
    const contest = createContest({ storage: memoryStorage(), now: clock.now, id: "abcd1234" });
    const audience = async (me: string, fav?: number | null): Promise<Audience> => ((await contest.state({ me, ...(fav === undefined ? {} : { fav }) })).body as { audience: Audience }).audience;
    return { contest, clock, audience };
  }

  it("lists each seated person with their favourite place (or none) and a seat, and never an id", async () => {
    const { contest, audience } = await hall();
    await contest.join({ me: "idbob12345", role: "seat", name: "Bob" });
    await contest.join({ me: "idcy123456", role: "seat", name: "Cy" });
    expect(await audience("idbob12345")).toEqual([{ name: "Bob", fav: null, seat: 0 }, { name: "Cy", fav: null, seat: 1 }]);
    await audience("idbob12345", 2);
    expect(await audience("idcy123456", 4)).toEqual([{ name: "Bob", fav: 2, seat: 0 }, { name: "Cy", fav: 4, seat: 1 }]);
    // a state request that says nothing about a favourite leaves it; `null` takes it away; a place that does not exist is none
    expect((await audience("idbob12345"))[0]!.fav).toBe(2);
    expect((await audience("idbob12345", null))[0]!.fav).toBeNull();
    await audience("idcy123456", 9);
    expect((await audience("idbob12345"))[1]!.fav).toBeNull();
    expect(JSON.stringify(await audience("idbob12345"))).not.toContain("idbob");
  });

  it("keeps a person in their seat for as long as they are seated, and gives a seat nobody holds to a newcomer", async () => {
    const { contest, clock, audience } = await hall();
    for (const [me, name] of [["idaa123456", "Aa"], ["idbb123456", "Bb"], ["idcc123456", "Cc"]] as const) await contest.join({ me, role: "seat", name });
    expect((await audience("idaa123456")).map((a) => a.seat)).toEqual([0, 1, 2]);
    clock.advance(20_000);
    await audience("idbb123456");
    await audience("idcc123456");
    clock.advance(15_000);
    // Aa has been quiet for 35 seconds and is no longer seated; the others have not moved
    expect(await audience("idbb123456")).toEqual([{ name: "Bb", fav: null, seat: 1 }, { name: "Cc", fav: null, seat: 2 }]);
    await contest.join({ me: "iddd123456", role: "seat", name: "Dd" });
    const now = await audience("idbb123456");
    expect(now.map((a) => [a.name, a.seat])).toEqual([["Bb", 1], ["Cc", 2], ["Dd", 0]]);
    // Aa comes back and finds the seat taken: a different one, and nobody else moves
    await contest.join({ me: "idaa123456", role: "seat", name: "Aa" });
    const back = await audience("idbb123456");
    expect(new Set(back.map((a) => a.seat)).size).toBe(4);
    expect(back.filter((a) => a.name !== "Aa").map((a) => [a.name, a.seat])).toEqual([["Bb", 1], ["Cc", 2], ["Dd", 0]]);
  });
});

describe("the crowd and the seated characters are drawn whole (requirements 25.2, 25.5, 25.6, 25.8)", () => {
  it("every kind of seated character has a text form with the name, its costume's class, and is different from the others; a name is escaped", () => {
    const drawn = KINDS.map((k) => seatedSvg(k, "Ann"));
    expect(new Set(drawn).size).toBe(KINDS.length);
    KINDS.forEach((k, i) => {
      expect(drawn[i]).toContain(`class="seated k-${k}"`);
      expect(drawn[i]).toMatch(/aria-label="Ann, in the seats, dressed as the [a-z ]+"/);
      expect(drawn[i]).not.toMatch(/NaN|undefined|Infinity/);
    });
    expect(seatedSvg("skeleton", '<script>"x"')).not.toContain("<script>");
    expect(seatedSvg("not-a-kind", "Ann")).toContain("k-skeleton");
  });

  it("a crowd member has a fan and a light exactly when it is told to, and is hidden from screen readers; the athlete's fan carries the number", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5 }), fc.boolean(), fc.boolean(), (tone, fan, light) => {
        const svg = crowdSvg(tone, fan, light);
        expect(svg.includes('class="cfan"')).toBe(fan);
        expect(svg.includes('class="plight"')).toBe(light);
        expect(svg).toContain('aria-hidden="true"');
        expect(svg).not.toMatch(/NaN|undefined|Infinity/);
      }),
      { numRuns: runs },
    );
    for (const n of [1, 3, 5]) {
      const svg = fanSvg(n);
      expect(svg).toContain(`>${n}</text>`);
      expect(svg).toContain(`a fan with the number ${n}`);
    }
    expect(fanSvg(Number.NaN)).toContain(">0</text>");
    expect(frontRowSvg()).toContain('class="ffan"');
  });
});
