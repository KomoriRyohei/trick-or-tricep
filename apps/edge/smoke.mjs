// Checks against a running instance of apps/edge (wrangler dev, or the deployed Worker).
//   node apps/edge/smoke.mjs <base-url>
//   SMOKE_SKIP_ALARM=1 node apps/edge/smoke.mjs <base-url>     skip the Deploy Baton alarm hand-over (it waits for a hold to end)
// For the Deploy Baton alarm check, start the Worker with a short hold:  wrangler dev --port 8787 --var BATON_HOLD_MS:3000
// Every hall check runs in a contest of its own (a random id), and typed cheers are marked as such in its record.
// The place lease (10 seconds) is checked by waiting for it. Exit code 0 only if every check passes. No dependencies: Node 24 and fetch.

const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("usage: node apps/edge/smoke.mjs <base-url>   e.g. http://127.0.0.1:8787");
  process.exit(2);
}
const skipAlarm = process.env.SMOKE_SKIP_ALARM === "1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Math.random().toString(36).replace(/[^a-z0-9]/g, "").slice(2, 8).padEnd(6, "x");
const contest = `smoke${run}`;
const token = `deploy:smoke-${run}`;
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const hall = (route, body) => post(`/api/hall/${route}?c=${contest}`, body).then((r) => r.json());
const hallState = async (me) => (await fetch(`${base}/api/hall/state?c=${contest}&me=${me}`)).json();
const status = async () => (await fetch(`${base}/baton/api/status?token=${encodeURIComponent(token)}`)).json();
const expect = (cond, what) => {
  if (!cond) throw new Error(what);
};
const CALL = "Nice wings! I can see the sky through your back! Hollow bones, zero percent body!";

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

await check("the page is the costume contest hall, in HTML, and loads the .js entry", async () => {
  const res = await fetch(base + "/");
  expect(res.status === 200 && /text\/html/.test(res.headers.get("content-type") ?? ""), `got ${res.status} ${res.headers.get("content-type")}`);
  const html = await res.text();
  expect(html.includes("/src/client/hall.js"), "the page does not load /src/client/hall.js");
  expect(html.includes("Costume Contest"), "the page is not the costume contest");
});

await check("a module is served with a JavaScript content type", async () => {
  for (const path of ["/src/client/hall.js", "/src/shared/contest.js", "/src/shared/poses.js"]) {
    const res = await fetch(base + path);
    const type = res.headers.get("content-type") ?? "";
    expect(res.status === 200 && /javascript/.test(type), `${path}: got ${res.status} ${type}`);
    expect(!/from\s*["'][^"']+\.ts["']/.test(await res.text()), `${path}: an import still points at a .ts file`);
  }
});

await check("the arena's old routes are gone (answered without any state)", async () => {
  for (const path of ["/api/state?me=x", "/api/take", "/api/shout", "/api/judge-preview"]) {
    const res = await post(path, { me: "x" });
    expect(res.status === 404, `${path} was ${res.status}`);
  }
});

await check("/api/hall/state answers for a new contest: five places, all house entrants, numbered 1 to 5, no round", async () => {
  const s = await hallState(`smoke-${run}`);
  expect(Array.isArray(s.places) && s.places.length === 5 && s.places.every((p, i) => p.house === true && p.number === i + 1), JSON.stringify(s).slice(0, 200));
  expect(s.round == null && ["ai", "house"].includes(s.judge), `round ${JSON.stringify(s.round)}, judge ${s.judge}`);
});

await check("a bad contest id and an extra key in a body are refused", async () => {
  expect((await fetch(`${base}/api/hall/state?c=NOT%20VALID&me=x`)).status === 400, "a bad contest id was not refused");
  expect((await post(`/api/hall/beat?c=${contest}`, { me: "x", image: [1] })).status === 400, "an extra key was not refused");
});

let racer = "";
await check("two simultaneous requests for one place: one is placed, the other is offered a free place", async () => {
  const [a, b] = await Promise.all([
    hall("step", { me: "ann", key: `ka-${run}`, kind: "werewolf", name: "Ann", place: 2 }),
    hall("step", { me: "ben", key: `kb-${run}`, kind: "mummy", name: "Ben", place: 2 }),
  ]);
  expect([a.result, b.result].sort().join() === "placed,taken", `got ${JSON.stringify([a, b])}`);
  racer = a.result === "placed" ? "ann" : "ben";
  const taken = a.result === "taken" ? a : b;
  expect(typeof taken.offered === "number" && taken.offered !== 2, `no free place offered: ${JSON.stringify(taken)}`);
});

await check("the state shows the holder among the five, house entrants labelled, and a fence", async () => {
  const s = await hallState("viewer");
  expect(s.places[2].house === false && s.places.filter((p) => p.house).length === 4 && s.places[2].fence % 2 === 0, JSON.stringify(s.places[2]));
});

let fence = 0;
await check("a round starts for a seat, the number call comes first, and then a typed cheer is judged and shown", async () => {
  await hall("join", { me: "bob", role: "seat", name: "Bob" });
  const started = await hall("start", { me: "bob" });
  expect(started.started === true, JSON.stringify(started));
  let s = await hallState("viewer");
  // the number call comes first (about 7 seconds): the three calls are fixed and no cheer is taken until the first pose starts
  expect(s.round?.running === true && s.round.intro === true && s.round.poses.map((p) => p.id).join() === "front-double-biceps,back-double-biceps,posedown", JSON.stringify(s.round).slice(0, 200));
  const early = await post(`/api/hall/cheer?c=${contest}`, { me: "bob", key: `c0-${run}`, place: 2, fence: s.places[2].fence, text: CALL, loud: 70, typed: true });
  expect(early.status === 409, `a cheer in the number call was ${early.status}`);
  await sleep(7500);
  s = await hallState("viewer");
  expect(s.round.intro === false, "the number call did not end");
  fence = s.places[2].fence;
  const out = await hall("cheer", { me: "bob", key: `c1-${run}`, place: 2, fence, text: CALL, loud: 70, name: "Bob", typed: true });
  expect(out.ok === true && out.shown === true && out.total > 0 && ["ai", "house"].includes(out.judge), JSON.stringify(out).slice(0, 200));
  const after = await hallState("viewer");
  expect(after.round.cheers.some((c) => c.name === "Bob" && c.place === 2), "the cheer is not shown to the others");
  expect(after.record.some((r) => /typed \(test\)/.test(r.text)), "the record does not mark it typed");
});

await check("a resend counts once, a second cheer inside six seconds is refused, and a stale fence is refused", async () => {
  const again = await hall("cheer", { me: "bob", key: `c1-${run}`, place: 2, fence, text: CALL, loud: 70, name: "Bob", typed: true });
  expect(again.shown === true, JSON.stringify(again).slice(0, 160));
  const s = await hallState("viewer");
  expect(s.round.cheers.filter((c) => c.place === 2).length === 1, "the cheer was counted twice");
  const fast = await post(`/api/hall/cheer?c=${contest}`, { me: "bob", key: `c2-${run}`, place: 2, fence, text: CALL, loud: 70, typed: true });
  expect(fast.status === 429, `a cheer inside six seconds was ${fast.status}`);
  const stale = await post(`/api/hall/cheer?c=${contest}`, { me: "cy", key: `c3-${run}`, place: 2, fence: fence + 2, text: CALL, loud: 70, typed: true });
  expect(stale.status === 409, `a cheer with a stale fence was ${stale.status}`);
});

await check("a place with no heartbeat goes back to the house within the lease (10 seconds)", async () => {
  // nobody beats for the racer: wait for the lease, polling the state
  let s;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    s = await hallState("viewer");
    if (s.places[2].house) break;
  }
  expect(s.places[2].house === true, `place 3 was never given back (the racer was ${racer})`);
  expect(s.places[2].fence % 2 === 1, "the fence did not change when the house took the place");
});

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
