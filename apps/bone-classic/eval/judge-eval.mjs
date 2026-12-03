// How steady and how sensible is the judge? Sends 22 fixed sample shouts, twice each, to a running server's judge-only endpoint
// (POST /api/judge-preview, which exists only outside the world arena and changes no game state), and prints a table:
// the parts, the comment, whether the two runs agree, and whether each lands in its expected band.
//   node eval/judge-eval.mjs [--base=http://127.0.0.1:8787]       (wrangler dev with the real model; `node server.ts` gives the house judge)
// Cost: about 40 neurons per judgement, so 44 judgements are about 1,800 of the 10,000 free neurons of a day. The 21 shouts that
// reach the model are spread over four e2e arenas, because each arena stops asking the model after 20 calls a day.
// A row marked "house" was not judged by the model (no AI binding, or the allocation is used up, or the model's answer was unusable).
const base = (process.argv.find((a) => a.startsWith("--base="))?.slice(7) ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
const run = Math.random().toString(36).slice(2, 8);
const arenas = [0, 1, 2, 3].map((k) => `e2e-eval-${run}-${k}`);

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
];

const BANDS = {
  strong: { label: "bite >= 25", ok: (r) => !r.moderated && r.parts.bite >= 25 },
  obvious: { label: "bite 15..30", ok: (r) => !r.moderated && r.parts.bite >= 15 && r.parts.bite <= 30 },
  praise: { label: "bite <= 12", ok: (r) => !r.moderated && r.parts.bite <= 12 },
  food: { label: "bite <= 15", ok: (r) => !r.moderated && r.parts.bite <= 15 },
  "off-topic": { label: "bite <= 5", ok: (r) => !r.moderated && r.parts.bite <= 5 },
  moderated: { label: "moderated", ok: (r) => r.moderated === true },
};

async function preview(arena, text, pose) {
  const res = await fetch(`${base}/api/judge-preview?arena=${arena}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, pose }) });
  if (res.status !== 200) throw new Error(`judge-preview answered ${res.status}: ${(await res.text()).slice(0, 120)}`);
  return res.json();
}

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const parts = (r) => (r.moderated ? "blocked" : `${r.parts.bite}/${r.parts.form}/${r.parts.fit}`);

const rows = [];
for (const [i, sample] of SAMPLES.entries()) {
  const arena = arenas[i % arenas.length];
  const a = await preview(arena, sample.text, sample.pose);
  const b = await preview(arena, sample.text, sample.pose);
  const agree = parts(a) === parts(b);
  rows.push({ i: i + 1, sample, a, b, agree, inBand: [BANDS[sample.group].ok(a), BANDS[sample.group].ok(b)] });
}

console.log(`server ${base}    parts are bite/form/fit (caps 45/15/10)\n`);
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
      BANDS[r.sample.group].label.padEnd(12),
      r.inBand.map((v) => (v ? "yes" : "NO")).join("/").padEnd(8),
      [...judges].join("+").padEnd(6),
      r.a.moderated ? "(not shown)" : cut(r.a.comment, 60),
    ].join(" "),
  );
}

const agreed = rows.filter((r) => r.agree).length;
const inBand = rows.flatMap((r) => r.inBand).filter(Boolean).length;
const house = rows.flatMap((r) => [r.a.judge, r.b.judge]).filter((j) => j === "house").length;
console.log(`\nthe two runs agree: ${agreed}/${rows.length}`);
console.log(`runs in their band: ${inBand}/${rows.length * 2}`);
console.log(`runs judged by the house judge: ${house}/${rows.length * 2}${house > 0 ? "  (the model was not used for those: check the AI binding and the allocation)" : ""}`);
for (const g of Object.keys(BANDS)) {
  const mine = rows.filter((r) => r.sample.group === g);
  console.log(`  ${g.padEnd(10)} in band ${mine.flatMap((r) => r.inBand).filter(Boolean).length}/${mine.length * 2}   (${BANDS[g].label})`);
}
const mean = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1) : "-");
const bites = (g) => rows.filter((r) => r.sample.group === g && !r.a.moderated).map((r) => r.a.parts.bite);
console.log(`mean bite: strong ${mean(bites("strong"))}, obvious ${mean(bites("obvious"))}, praise ${mean(bites("praise"))}, food ${mean(bites("food"))}, off-topic ${mean(bites("off-topic"))}`);
