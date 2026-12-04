// Checks against a running instance of apps/edge (wrangler dev, or the deployed Worker).
//   node apps/edge/smoke.mjs <base-url>
//   SMOKE_SKIP_ALARM=1 node apps/edge/smoke.mjs <base-url>     skip the two alarm hand-overs (they wait for a hold to end)
// For the Deploy Baton alarm check, start the Worker with a short hold:  wrangler dev --port 8787 --var BATON_HOLD_MS:3000
// Bone Classic's hold is always 5 seconds. Every Bone Classic check runs in an arena of its own (e2e-<random>), never in "world".
// Exit code 0 only if every check passes. No dependencies: Node 24 and fetch.

const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("usage: node apps/edge/smoke.mjs <base-url>   e.g. http://127.0.0.1:8787");
  process.exit(2);
}
const skipAlarm = process.env.SMOKE_SKIP_ALARM === "1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Math.random().toString(36).slice(2, 8);
const arena = `e2e-${run}`;
const token = `deploy:smoke-${run}`;
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const status = async () => (await fetch(`${base}/baton/api/status?token=${encodeURIComponent(token)}`)).json();
const boneState = async (me, seat = "") => (await fetch(`${base}/api/state?arena=${arena}&me=${me}${seat ? `&seat=${seat}` : ""}`)).json();
const expect = (cond, what) => {
  if (!cond) throw new Error(what);
};

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name}: ${error.message}`);
  }
}

await check("/healthz is 200 ok", async () => {
  const res = await fetch(base + "/healthz");
  expect(res.status === 200 && (await res.text()) === "ok", `got ${res.status}`);
});

await check("the page is Bone Classic's, in HTML, and loads the .js entry", async () => {
  const res = await fetch(base + "/");
  expect(res.status === 200 && /text\/html/.test(res.headers.get("content-type") ?? ""), `got ${res.status} ${res.headers.get("content-type")}`);
  const html = await res.text();
  expect(html.includes("/src/client/main.js"), "the page does not load /src/client/main.js");
  expect(html.includes("Bone Classic"), "the page is not Bone Classic");
});

await check("a module is served with a JavaScript content type", async () => {
  for (const path of ["/src/client/main.js", "/src/shared/poses.js"]) {
    const res = await fetch(base + path);
    const type = res.headers.get("content-type") ?? "";
    expect(res.status === 200 && /javascript/.test(type), `${path}: got ${res.status} ${type}`);
    expect(!/from\s*["'][^"']+\.ts["']/.test(await res.text()), `${path}: an import still points at a .ts file`);
  }
});

await check("/api/state answers for an e2e arena: the pose, a free microphone, the house skeleton's belt", async () => {
  const res = await fetch(`${base}/api/state?arena=${arena}&me=smoke-${run}`);
  const body = await res.json();
  expect(res.status === 200 && body.mic?.state === "free" && body.belt?.score === 0 && typeof body.pose?.id === "string", `got ${res.status} ${JSON.stringify(body).slice(0, 160)}`);
});

await check("the world arena is closed to typed shouts and to the judge preview (answered without any state)", async () => {
  const typed = await post("/api/shout", { me: `smoke-${run}`, seat: `s-${run}`, key: `k-${run}`, fence: 1, text: "hello", loud: 50, typed: true });
  expect(typed.status === 403, `a typed shout in the world was ${typed.status}`);
  const preview = await post("/api/judge-preview", { text: "hello" });
  expect(preview.status === 404, `the judge preview in the world was ${preview.status}`);
});

let first = "";
let second = "";
await check("two simultaneous presses on the microphone of an e2e arena: one receives, one is queued", async () => {
  const [a, b] = await Promise.all([
    post(`/api/take?arena=${arena}`, { me: "ann", seat: `sa-${run}`, key: `ta-${run}`, name: "Ann" }).then((r) => r.json()),
    post(`/api/take?arena=${arena}`, { me: "ben", seat: `sb-${run}`, key: `tb-${run}`, name: "Ben" }).then((r) => r.json()),
  ]);
  expect([a.result, b.result].sort().join() === "queued,received", `got ${JSON.stringify([a, b])}`);
  [first, second] = a.result === "received" ? [`sa-${run}`, `sb-${run}`] : [`sb-${run}`, `sa-${run}`];
});

await check("the state shows the hold, the queue, and the fence", async () => {
  const s = await boneState("viewer", first);
  expect(s.mic.state === "held" && s.mic.waiting === 1 && s.mic.fence === 1 && s.mic.holderIsMe === true, JSON.stringify(s.mic));
});

// One call per kind, about that kind's own flaw (the same lines as the page's how-to examples, requirements 22.1).
// The typed shout is taken from the kind on stage, read from /api/state, so "judged, scores, takes the belt" holds for every kind.
const CALLS = {
  skeleton: "Abs? That's a xylophone!",
  mummy: "Unwrap one arm, we still can't see a bicep!",
  werewolf: "Nice fur! The razor gave up!",
  monster: "Two arms, two sizes, zero refunds!",
};
await check("a typed shout in the e2e arena is judged, scores, takes the belt and is marked in the record", async () => {
  const me = first === `sa-${run}` ? "ann" : "ben";
  const kind = (await boneState("viewer")).contestant?.kind;
  expect(typeof kind === "string" && kind in CALLS, `the kind on stage is ${JSON.stringify(kind)}`);
  const res = await post(`/api/shout?arena=${arena}`, { me, seat: first, key: `sh-${run}`, fence: 1, text: CALLS[kind], loud: 70, name: me, typed: true });
  const body = await res.json();
  expect(res.status === 200 && body.ok === true && body.total > 0 && body.took === true, `got ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  expect(["ai", "house"].includes(body.judge), `the judge is ${body.judge}`);
  const s = await boneState("viewer");
  expect(s.belt.score === body.total && s.record.some((r) => /typed \(test\)/.test(r.text)), JSON.stringify(s.belt));
});

await check("a late shout is refused and the record says so", async () => {
  const res = await post(`/api/shout?arena=${arena}`, { me: "ann", seat: first, key: `late-${run}`, fence: 1, text: "Too late!", loud: 70, typed: true });
  expect(res.status === 409, `a shout with a stale fence was ${res.status}`);
  const s = await boneState("viewer");
  expect(s.record[0].text === "refused: the microphone had moved on (fence 1 is stale)", s.record[0].text);
});

if (skipAlarm) {
  console.log("skip  the alarm hand-overs (SMOKE_SKIP_ALARM=1)");
} else {
  // Reading the state also moves an expired hold on (lazily), so this shows the hand-over, not which of the two did it.
  await check("Bone Classic hand-over: the queued seat is next after the 5 seconds, with the next fence", async () => {
    const other = `alarm-${run}`;
    const a = await post(`/api/take?arena=${arena}-b`, { me: "ann", seat: `x-${run}`, key: `xa-${run}` }).then((r) => r.json());
    const b = await post(`/api/take?arena=${arena}-b`, { me: "ben", seat: `y-${run}`, key: `xb-${run}` }).then((r) => r.json());
    expect(a.result === "received" && b.result === "queued", JSON.stringify([a, b]));
    await sleep(5500);
    let s = await (await fetch(`${base}/api/state?arena=${arena}-b&me=${other}&seat=y-${run}`)).json();
    for (let i = 0; i < 20 && !s.mic.myTurn; i++) {
      await sleep(500);
      s = await (await fetch(`${base}/api/state?arena=${arena}-b&me=${other}&seat=y-${run}`)).json();
    }
    expect(s.mic.state === "delivered" && s.mic.myTurn === true && s.mic.fence === 2, JSON.stringify(s.mic));
  });
}

let winner = "";
let loser = "";
await check("Deploy Baton: two simultaneous takes: one received, one queued", async () => {
  const [a, b] = await Promise.all([
    post("/baton/api/take", { token, as: "ann", key: `ka-${run}` }).then((r) => r.json()),
    post("/baton/api/take", { token, as: "ben", key: `kb-${run}` }).then((r) => r.json()),
  ]);
  expect([a.result, b.result].sort().join() === "queued,received", `got ${JSON.stringify([a, b])}`);
  [winner, loser] = a.result === "received" ? ["ann", "ben"] : ["ben", "ann"];
});

let leftMs = Infinity;
await check("Deploy Baton: status names the one who received it, with the other queued", async () => {
  const s = await status();
  expect(s.holder === winner && s.state === "held" && s.fence === 0 && s.queue.join() === loser, JSON.stringify(s));
  leftMs = s.leftMs;
});

if (!skipAlarm) {
  await check("Deploy Baton alarm hand-over: at the end of the hold the queued caller is the holder, nobody asked", async () => {
    expect(leftMs <= 30_000, `the hold is ${leftMs} ms left; start the Worker with --var BATON_HOLD_MS:3000 or set SMOKE_SKIP_ALARM=1`);
    await sleep(leftMs + 500);
    let s = await status();
    // The alarm may be a moment late. Look for up to 10 more seconds, and never ask with a take.
    for (let i = 0; i < 20 && s.holder !== loser; i++) {
      await sleep(500);
      s = await status();
    }
    expect(s.holder === loser && s.state === "delivered" && s.fence === 1 && s.expired === false, JSON.stringify(s));
    const again = await post("/baton/api/take", { token, as: loser, key: `kc-${run}` }).then((r) => r.json());
    expect(again.result === "received" && again.fence === 1, `the queued caller's take was ${JSON.stringify(again)}`);
    const old = await fetch(`${base}/baton/api/check?token=${encodeURIComponent(token)}&as=${winner}&fence=0`);
    expect(old.status === 409, `the old fence is not stale: ${old.status}`);
  });
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 && results.length > 0 ? 0 : 1);
