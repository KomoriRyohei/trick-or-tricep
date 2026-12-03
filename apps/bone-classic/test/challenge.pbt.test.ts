import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { challengeLink, challengeVerdict, readChallenge } from "../src/shared/challenge.ts";
import { isBlocked } from "../src/shared/moderation.ts";
import { cleanName, validName } from "../src/shared/names.ts";
import { readParams, validArena } from "../src/shared/params.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

describe("P17: the challenge link", () => {
  it("gives back the score and a name that passes the word list, whatever the name was", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.string({ maxLength: 60 }), (score, name) => {
        const link = challengeLink(score, name, "world");
        const q = new URL(link, "https://x.test").searchParams;
        const c = readChallenge(q.get("beat"), q.get("by"));
        expect(c).not.toBeNull();
        expect(c!.beat).toBe(score);
        expect(isBlocked(c!.by)).toBe(false);
        expect([...c!.by].length).toBeLessThanOrEqual(20);
      }),
      { numRuns: runs },
    );
  });

  it("keeps a clean name as it is, and names the arena outside the world", () => {
    const link = challengeLink(87, "Ann Bones", "e2e-abc");
    expect(link).toBe("/?beat=87&by=Ann%20Bones&arena=e2e-abc");
    expect(challengeLink(87, "Ann", "world")).toBe("/?beat=87&by=Ann");
    const q = new URL(link, "https://x.test").searchParams;
    expect(readChallenge(q.get("beat"), q.get("by"))).toEqual({ beat: 87, by: "Ann Bones" });
  });

  it("shows no target for a score that is not 0 to 100, and a safe name for a blocked one", () => {
    for (const beat of [null, "", "abc", "101", "-1", "1e2", "12.5", "1000"]) expect(readChallenge(beat, "Ann")).toBeNull();
    expect(readChallenge("50", "f u c k")!.by).toBe("a skeleton");
    expect(readChallenge("50", null)!.by).toBe("a skeleton");
    expect(readChallenge("50", "<script>alert(1)</script>")!.by).not.toMatch(/[<>()]/);
  });

  it("a score above the target beats it; equal ties; below falls short", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), (beat, score) => {
        expect(challengeVerdict(beat, score)).toBe(score > beat ? "beaten" : score === beat ? "tied" : "short");
      }),
      { numRuns: runs },
    );
  });
});

describe("the address of the page", () => {
  it("takes an arena of letters, digits and dashes up to 32, and falls back to the world", () => {
    fc.assert(fc.property(fc.stringMatching(/^[A-Za-z0-9-]{1,32}$/), (id) => readParams(`?arena=${id}`).arena === id), { numRuns: runs });
    for (const bad of ["", "a b", "a_b", "x".repeat(33), "../x", "a/b"]) {
      expect(validArena(bad)).toBe(false);
      expect(readParams(`?arena=${encodeURIComponent(bad)}`).arena).toBe("world");
    }
    expect(readParams("").world).toBe(true);
    expect(readParams("?arena=test").world).toBe(false);
  });

  it("P21: ?name= prefills the name with the field's own rule, and a bad one gives nothing", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (raw) => {
        const n = readParams(`?name=${encodeURIComponent(raw)}`).name;
        if (n !== null) {
          expect(isBlocked(n)).toBe(false);
          expect([...n].length).toBeLessThanOrEqual(20);
          expect(n).toBe(validName(raw));
          expect(cleanName(raw, "x")).toBe(n);
        } else {
          expect(cleanName(raw, "x")).toMatch(/^Skeleton #\d+$/);
        }
      }),
      { numRuns: runs },
    );
    expect(readParams("?name=Ann%20Bones").name).toBe("Ann Bones");
    expect(readParams("?name=f%20u%20c%20k").name).toBeNull();
    expect(readParams("?name=").name).toBeNull();
    expect(readParams("").name).toBeNull();
    expect(readParams("?name=%3Cb%3EAnn%3C%2Fb%3E").name).toBe("bAnnb");
  });

  it("ignores ?say in the world arena and reads it elsewhere, with loud and wait inside their ranges", () => {
    expect(readParams("?say=hello").say).toBeNull();
    expect(readParams("?arena=world&say=hello").say).toBeNull();
    const p = readParams("?arena=t&say=Abs%3F&loud=250&wait=99999999");
    expect([p.say, p.loud, p.wait]).toEqual(["Abs?", 100, 30000]);
    expect(readParams("?arena=t&say=x&loud=abc").loud).toBe(50);
  });
});
