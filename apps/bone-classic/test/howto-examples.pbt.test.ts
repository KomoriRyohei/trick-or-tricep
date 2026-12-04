import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { en } from "../src/copy/en.ts";
import { KINDS } from "../src/shared/kinds.ts";
import { exampleIndex } from "../src/shared/haunt.ts";
import { isBlocked } from "../src/shared/moderation.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);

/** P-22.1: the how-to example is about the flaw of the kind on stage (requirements 22.1). */
describe("the how-to examples are per kind", () => {
  it("has three different, quoted-able, clean examples for every kind, and no kind shares one with another", () => {
    const seen = new Set<string>();
    for (const kind of KINDS) {
      const list = en.howto.examplesFor(kind);
      expect(list, kind).toHaveLength(3);
      expect(new Set(list).size).toBe(3);
      for (const line of list) {
        expect(isBlocked(line), line).toBe(false);
        expect(line.length).toBeLessThanOrEqual(60);
        expect(seen.has(line), `${line} is in two kinds`).toBe(false);
        seen.add(line);
      }
    }
  });

  it("gives an unknown or missing kind the skeleton's three, and every pose picks one of the kind's own", () => {
    expect(en.howto.examplesFor(undefined)).toEqual(en.howto.examples.skeleton);
    fc.assert(
      fc.property(fc.constantFrom(...KINDS), fc.integer({ min: -5, max: 500 }), fc.string(), (kind, pose, junk) => {
        const list = en.howto.examplesFor(kind);
        expect(list).toContain(list[exampleIndex(pose, list.length)]!);
        if (!(KINDS as readonly string[]).includes(junk)) expect(en.howto.examplesFor(junk)).toEqual(en.howto.examples.skeleton);
      }),
      { numRuns: runs },
    );
  });

  it("names a flaw of its own kind: the skeleton's lines are not offered to a wolf, a mummy or the monster", () => {
    for (const kind of KINDS) if (kind !== "skeleton") for (const line of en.howto.examplesFor(kind)) expect(en.howto.examples.skeleton).not.toContain(line);
  });
});
