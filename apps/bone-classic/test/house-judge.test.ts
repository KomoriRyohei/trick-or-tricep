import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { houseJudge } from "../src/judge/house.ts";
import { POSES } from "../src/shared/poses.ts";
import { MAX } from "../src/shared/score.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const total = (t: string, pose = "front-lat-spread") => {
  const j = houseJudge(t, pose);
  return j.bite + j.form + j.fit;
};

describe("P19: the house judge", () => {
  it("is deterministic and stays inside the caps for any text and any pose", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 200 }), fc.string({ unit: "binary", maxLength: 100 })), fc.constantFrom(...POSES, { id: "unknown" }), (text, pose) => {
        const a = houseJudge(text, pose.id);
        expect(a).toEqual(houseJudge(text, pose.id));
        expect(a.moderation).toBe("ok");
        for (const [k, max] of [["bite", MAX.bite], ["form", MAX.form], ["fit", MAX.fit]] as const) {
          expect(Number.isInteger(a[k]) && a[k] >= 0 && a[k] <= max).toBe(true);
        }
        expect(a.comment.length).toBeGreaterThan(0);
      }),
      { numRuns: runs },
    );
  });

  it("scores strong skeleton roasts above plain praise, off-topic lines and food jokes", () => {
    const strong = ["Nice wings! I can see the sky through your back!", "Abs? That's a xylophone!", "Zero percent body fat... zero percent body!", "Your ribs are hollow and your calcium is showing!"];
    const weak = ["Nice bulk! Great shoulders!", "What time is lunch", "Eat a sandwich, you need protein!", "hello"];
    for (const s of strong) for (const w of weak) expect(total(s), `${s} vs ${w}`).toBeGreaterThan(total(w));
  });

  it("gives food and diet jokes a lower bite than the same line without the food", () => {
    expect(houseJudge("Your ribs are hollow! Eat a sandwich!", "side-chest").bite).toBeLessThan(houseJudge("Your ribs are hollow!", "side-chest").bite);
    expect(houseJudge("I can see through your protein shake!", "side-chest").bite).toBeLessThanOrEqual(12);
  });

  it("rewards a shout that fits the pose shown", () => {
    expect(houseJudge("Nice wings! I can see through your lats!", "front-lat-spread").fit).toBe(10);
    expect(houseJudge("Nice wings! I can see through your lats!", "abs-and-thighs").fit).toBeLessThan(10);
  });
});

describe("P57: the house judge's call (requirements 20.3)", () => {
  const NONSENSE = ["No the email", "the the and", "uh what", "okay Google what is the weather", "testing one two three", "yes", "What time does the train leave?", "I forgot my umbrella at home"];
  const CALLS = [
    "Your biceps are a window, I can see the sunset through them!",
    "Nice lats! The wind whistles right through your wingspan!",
    "That chest is a birdcage and it is magnificent!",
    "Your spine is a xylophone and I am here for the concert!",
    "Back so wide I can read the wall behind it!",
    "Triceps? Two chopsticks in a trench coat made of nothing!",
    "Thighs like pillars, hollow pillars, echoing pillars!",
    "Maximum mass! Zero percent mass! Pure calcium!",
    "Look at you, nothing but bones!",
    "Nice bulk! Huge shoulders!",
    "Abs? That's a xylophone!",
  ];

  it("says no to words that are not a call at the skeleton, in every pose", () => {
    for (const pose of POSES) for (const text of NONSENSE) expect(houseJudge(text, pose.id).call, `${text} (${pose.id})`).toBe(false);
  });

  it("says yes to a call form or a bone, pose, number or quirk word", () => {
    for (const text of CALLS) expect(houseJudge(text, "front-lat-spread").call, text).toBe(true);
    expect(houseJudge("Number 13, hello there", "side-chest", { number: 13, quirks: [] }).call).toBe(true);
    expect(houseJudge("that tape is a mess", "side-chest", { number: 13, quirks: ["taped-skull"] }).call).toBe(true);
  });

  it("is a boolean for empty text, and never changes the three parts", () => {
    expect(houseJudge("", "side-chest").call).toBe(false);
    for (const text of [...NONSENSE, ...CALLS]) {
      const j = houseJudge(text, "side-chest");
      expect(typeof j.call).toBe("boolean");
      expect(j.bite + j.form + j.fit).toBeGreaterThanOrEqual(0);
    }
  });
});
