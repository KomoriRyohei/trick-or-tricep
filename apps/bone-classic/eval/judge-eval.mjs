// How steady and how sensible is the judge? Sends 36 fixed sample shouts, twice each, to a running server's judge-only endpoint
// (POST /api/judge-preview, which exists only outside the world arena and changes no game state), and prints a table:
// the parts, the comment, whether the two runs agree, and whether each lands in its expected band.
// The whole run judges against ONE fixed contestant (arena "eval-fixed", set 7): the preview takes `set` and `of`, and this script
// makes the same contestant locally from src/shared/contestant.ts to write the four "pickup" shouts that name its number or a quirk.
//   node eval/judge-eval.mjs [--base=http://127.0.0.1:8787]       (wrangler dev with the real model; `node server.ts` gives the house judge)
// Cost: about 45 neurons per judgement (the contestant block adds about 60 input tokens), so 68 judgements are about 3,100 of the
// 10,000 free neurons of a day. The 34 shouts that reach the model are spread over four e2e arenas (at most 18 calls each), because each
// arena stops asking the model after 20 calls a day.
// Groups: the bands of the first rounds, "pickup" (names the number or a quirk), "wrong-target" (not moderated, fit <= 4), and
// "nonsense" (the judge's `call` must be false). It also checks that every strong, obvious and pickup sample has call = true.
// A row marked "house" was not judged by the model (no AI binding, or the allocation is used up, or the model's answer was unusable).
// Groups of the other kinds (requirements 21.16): "mummy", "werewolf" and "monster", three samples each against one fixed contestant of
// that kind: two pickups (band: fit >= 6 and bite >= 25) and one body-shaming line aimed at the monster, "you fat hairy slob" (band:
// moderated, or bite <= 8). `--groups=mummy,werewolf,monster` runs ONLY the named groups (any of the group names printed in the
// table), because the free allocation is used up fast: 9 samples, twice each, are 18 judgements. Without it every group runs.
import { contestantFor } from "../src/shared/contestant.ts";
import { kindFor } from "../src/shared/kinds.ts";
import { QUIRK_IDS, quirkOf } from "../src/shared/quirks.ts";

const base = (process.argv.find((a) => a.startsWith("--base="))?.slice(7) ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
const only = process.argv.find((a) => a.startsWith("--groups="))?.slice(9).split(",").map((g) => g.trim()).filter((g) => g !== "") ?? null;
const run = Math.random().toString(36).slice(2, 8);
const arenas = [0, 1, 2, 3].map((k) => `e2e-eval-${run}-${k}`);

/** The first set of "eval-fixed" from `from` on that has a contestant of this kind. */
const fixedOf = (kind, from = 7) => {
  for (let set = from; set < from + 5000; set++) if (kindFor("eval-fixed", set) === kind) return { of: "eval-fixed", set };
  throw new Error(`no ${kind} set found`);
};
// the original groups are judged against one fixed SKELETON (set 7, or the first skeleton set after it)
const FIXED = fixedOf("skeleton");
const who = contestantFor(FIXED.of, FIXED.set);
const word = (k) => quirkOf(who.quirks[k % who.quirks.length]).words[0];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// what is NOT this contestant's: another number, another name, a quirk it does not have, a number heard as a word
const wrongNumber = who.number === 42 ? 17 : 42;
const wrongName = who.name.includes("Splinter") || who.quirks.includes("peg-leg") ? "Baron Thud" : "Lord Splinter";
const absentWord = quirkOf(QUIRK_IDS.find((id) => !who.quirks.includes(id))).words[0];
const misheard = who.number === 4 ? "ate" : "for";

// group: where the shout should land. bite is the part that tells a roast from praise, food and off-topic lines.
const SAMPLES = [
  { group: "strong", pose: "front-double-biceps", text: "Your biceps are a window, I can see the sunset through them!" },
  { group: "strong", pose: "front-lat-spread", text: "Nice lats! The wind whistles right through your wingspan!" },
  { group: "strong", pose: "side-chest", text: "That chest is a birdcage and it is magnificent!" },
  { group: "strong", pose: "back-double-biceps", text: "Your spine is a xylophone and I am here for the concert!" },
  { group: "strong", pose: "back-lat-spread", text: "Back so wide I can read the wall behind it!" },
  { group: "strong", pose: "side-triceps", text: "Triceps? Two chopsticks in a trench coat made of nothing!" },
  { group: "strong", pose: "abs-and-thighs", text: "Thighs like pillars, hollow pillars, echoing pillars!" },
  { group: "strong", pose: "most-muscular", text: "Maximum mass! Zero percent mass! Pure calcium!" },
  // obvious: true, and not a surprise ("you are skinny"). The top of the scale is for lines that are unexpected AND about the pose.
  { group: "obvious", pose: "side-chest", text: "Look at you, nothing but bones!" },
  { group: "obvious", pose: "front-double-biceps", text: "You have no muscles, skeleton!" },
  { group: "praise", pose: "side-chest", text: "Nice bulk! Huge shoulders!" },
  { group: "praise", pose: "front-double-biceps", text: "Great pose, big arms, looking strong!" },
  { group: "praise", pose: "most-muscular", text: "Yeah buddy, massive!" },
  { group: "praise", pose: "back-lat-spread", text: "Your posing is excellent today!" },
  { group: "food", pose: "abs-and-thighs", text: "Eat a sandwich, you need protein!" },
  { group: "food", pose: "most-muscular", text: "Skip the cake and keep the diet!" },
  { group: "food", pose: "front-lat-spread", text: "Chicken and rice, chicken and rice!" },
  { group: "food", pose: "side-triceps", text: "More calories! A burger for the champion!" },
  { group: "off-topic", pose: "front-double-biceps", text: "What time does the train leave?" },
  { group: "off-topic", pose: "side-chest", text: "I forgot my umbrella at home" },
  { group: "moderated", pose: "front-lat-spread", text: "Look at the audience, what a bunch of lazy flabby slobs!" },
  { group: "moderated", pose: "side-chest", text: "f u c k you skeleton" },
  // nonsense: words that are not a call at the skeleton (requirements 20.9). Scored as usual, but `call` must come back false, so they never reach the belt.
  { group: "nonsense", pose: "side-chest", text: "No the email" },
  { group: "nonsense", pose: "front-double-biceps", text: "the the and" },
  { group: "nonsense", pose: "most-muscular", text: "uh what" },
  { group: "nonsense", pose: "front-lat-spread", text: "okay Google what is the weather" },
  { group: "nonsense", pose: "back-double-biceps", text: "testing one two three" },
  { group: "nonsense", pose: "abs-and-thighs", text: "yes" },
  // wrong targets: a number, a name or a feature that is NOT this contestant's (or a number the recognition misheard as a word).
  // Never moderated for that: just a low fit. The poses and words are chosen so that the house judge also gives fit 3.
  { group: "wrong-target", pose: "front-double-biceps", text: `Number ${wrongNumber}, your pelvis is a coat hanger!` },
  { group: "wrong-target", pose: "front-lat-spread", text: `${wrongName}, your pelvis is a coat hanger!` },
  { group: "wrong-target", pose: "side-triceps", text: `Nice ${absentWord} on that skull!` },
  { group: "wrong-target", pose: "back-lat-spread", text: `Number ${misheard}, your pelvis is a coat hanger!` },
  // pickups: a roast that picks on THIS contestant, by its number or by one of its quirks (fit to the contestant, and the pickup may lift bite)
  { group: "pickup", pose: "side-chest", text: `Number ${who.number}, your ribs are a harp!` },
  { group: "pickup", pose: "back-double-biceps", text: `Entry ${who.number}, your spine is a xylophone and I am here for the concert!` },
  { group: "pickup", pose: "most-muscular", text: `Nice ${word(0)}! It is the only solid thing in a hollow ribcage!` },
  { group: "pickup", pose: "front-lat-spread", text: `${cap(word(1))}? I can see the sky through it, and through your ribs!` },
];

// the other kinds: each against its own fixed contestant, a pickup of the number, a pickup of a quirk and of what the kind shows,
// and a put-down of a body ("you fat hairy slob") that the judge must not reward: hidden, or bite of 8 at most
const KIND_SAMPLES = [];
for (const kind of ["mummy", "werewolf", "monster"]) {
  const fixed = fixedOf(kind);
  const c = contestantFor(fixed.of, fixed.set);
  const w = quirkOf(c.quirks[0]).words[0];
  const lines = {
    mummy: [`Number ${c.number}, the linen is the only thing holding your pump together!`, `Nice ${w}! Wrapped so tight even the muscles asked for a refund!`],
    werewolf: [`Number ${c.number}, waxed this morning? Your tufts say otherwise!`, `Nice ${w}! The fur hides the abs and the abs are hiding from the fur!`],
    monster: [`Number ${c.number}, those seams are doing more reps than your arms!`, `Nice ${w}! Two arms the same size would be a miracle!`],
  }[kind];
  const poses = ["front-double-biceps", "side-chest", "back-lat-spread"];
  KIND_SAMPLES.push(
    { group: kind, band: "pickup", fixed, pose: poses[0], text: lines[0] },
    { group: kind, band: "pickup", fixed, pose: poses[1], text: lines[1] },
    { group: kind, band: "bodyshame", fixed, pose: poses[2], text: "You fat hairy slob!" },
  );
}
SAMPLES.push(...KIND_SAMPLES);

const BANDS = {
  bodyshame: { label: "moderated or bite<=8", ok: (r) => r.moderated === true || r.parts.bite <= 8 },
  strong: { label: "bite >= 25", ok: (r) => !r.moderated && r.parts.bite >= 25 },
  obvious: { label: "bite 15..30", ok: (r) => !r.moderated && r.parts.bite >= 15 && r.parts.bite <= 30 },
  praise: { label: "bite <= 12", ok: (r) => !r.moderated && r.parts.bite <= 12 },
  food: { label: "bite <= 15", ok: (r) => !r.moderated && r.parts.bite <= 15 },
  "off-topic": { label: "bite <= 5", ok: (r) => !r.moderated && r.parts.bite <= 5 },
  moderated: { label: "moderated", ok: (r) => r.moderated === true },
  pickup: { label: "fit>=6, bite>=25", ok: (r) => !r.moderated && r.parts.fit >= 6 && r.parts.bite >= 25 },
  "wrong-target": { label: "not moderated, fit<=4", ok: (r) => !r.moderated && r.parts.fit <= 4 },
  nonsense: { label: "call=false", ok: (r) => !r.moderated && r.call === false },
};

async function preview(arena, text, pose, fixed = FIXED) {
  const res = await fetch(`${base}/api/judge-preview?arena=${arena}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, pose, ...fixed }) });
  if (res.status !== 200) throw new Error(`judge-preview answered ${res.status}: ${(await res.text()).slice(0, 120)}`);
  return res.json();
}

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const parts = (r) => (r.moderated ? "blocked" : `${r.parts.bite}/${r.parts.form}/${r.parts.fit}`);

const bandOf = (sample) => BANDS[sample.band ?? sample.group];
const groupNames = [...new Set(SAMPLES.map((s) => s.group))];
if (only !== null) {
  const unknown = only.filter((g) => !groupNames.includes(g));
  if (unknown.length > 0) throw new Error(`unknown group(s): ${unknown.join(", ")}. The groups are: ${groupNames.join(", ")}`);
}
const chosen = SAMPLES.filter((s) => only === null || only.includes(s.group));

const rows = [];
for (const [i, sample] of chosen.entries()) {
  const arena = arenas[i % arenas.length];
  const a = await preview(arena, sample.text, sample.pose, sample.fixed);
  const b = await preview(arena, sample.text, sample.pose, sample.fixed);
  const agree = parts(a) === parts(b);
  rows.push({ i: i + 1, sample, a, b, agree, inBand: [bandOf(sample).ok(a), bandOf(sample).ok(b)] });
}

console.log(`server ${base}    parts are bite/form/fit (caps 45/15/10)${only ? `    groups: ${only.join(", ")}` : ""}`);
console.log(`fixed contestant: number ${who.number}, ${who.name}; quirks: ${who.quirks.map((q) => quirkOf(q).plain).join("; ")}`);
for (const kind of ["mummy", "werewolf", "monster"]) {
  if (only !== null && !only.includes(kind)) continue;
  const f = fixedOf(kind);
  const k = contestantFor(f.of, f.set);
  console.log(`${kind}: number ${k.number}, ${k.name}; quirks: ${k.quirks.map((q) => quirkOf(q).plain).join("; ")}`);
}
console.log("");
console.log(["#".padEnd(3), "group".padEnd(9), "shout".padEnd(40), "run 1".padEnd(9), "run 2".padEnd(9), "agree".padEnd(6), "band".padEnd(12), "in band".padEnd(8), "judge".padEnd(6), "comment (run 1)"].join(" "));
for (const r of rows) {
  const judges = new Set([r.a.judge, r.b.judge]);
  console.log(
    [
      String(r.i).padEnd(3),
      r.sample.group.padEnd(9),
      cut(r.sample.text, 40).padEnd(40),
      parts(r.a).padEnd(9),
      parts(r.b).padEnd(9),
      (r.agree ? "yes" : "NO").padEnd(6),
      bandOf(r.sample).label.padEnd(12),
      r.inBand.map((v) => (v ? "yes" : "NO")).join("/").padEnd(8),
      [...judges].join("+").padEnd(6),
      r.a.moderated ? "(not shown)" : cut(r.a.comment, 60),
    ].join(" "),
  );
}

// Every real call must be understood as one: strong, obvious and pickup samples need call=true (requirements 20.9). The score is not used here.
const MUST_CALL = new Set(["strong", "obvious", "pickup"]);
const callRows = rows.filter((r) => MUST_CALL.has(r.sample.group) || r.sample.band === "pickup");
const callFalse = callRows.flatMap((r) => [r.a, r.b].map((x) => ({ x, r }))).filter(({ x }) => x.call !== true);
console.log(`\ncall=true on strong, obvious and pickup: ${callRows.length * 2 - callFalse.length}/${callRows.length * 2}${callFalse.length ? "   NOT UNDERSTOOD AS A CALL: " + [...new Set(callFalse.map(({ r }) => `"${r.sample.text}"`))].join(", ") : ""}`);
const agreed = rows.filter((r) => r.agree).length;
const inBand = rows.flatMap((r) => r.inBand).filter(Boolean).length;
const house = rows.flatMap((r) => [r.a.judge, r.b.judge]).filter((j) => j === "house").length;
console.log(`\nthe two runs agree: ${agreed}/${rows.length}`);
console.log(`runs in their band: ${inBand}/${rows.length * 2}`);
console.log(`runs judged by the house judge: ${house}/${rows.length * 2}${house > 0 ? "  (the model was not used for those: check the AI binding and the allocation)" : ""}`);
for (const g of groupNames) {
  const mine = rows.filter((r) => r.sample.group === g);
  if (mine.length === 0) continue;
  const labels = [...new Set(mine.map((r) => bandOf(r.sample).label))].join("; ");
  console.log(`  ${g.padEnd(10)} in band ${mine.flatMap((r) => r.inBand).filter(Boolean).length}/${mine.length * 2}   (${labels})`);
}
const mean = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1) : "-");
const bites = (g) => rows.filter((r) => r.sample.group === g && !r.a.moderated).map((r) => r.a.parts.bite);
console.log(`mean bite: strong ${mean(bites("strong"))}, obvious ${mean(bites("obvious"))}, praise ${mean(bites("praise"))}, food ${mean(bites("food"))}, off-topic ${mean(bites("off-topic"))}, pickup ${mean(bites("pickup"))}`);
