// Checks against a running instance of apps/edge (wrangler dev, or the deployed Worker).
//   node apps/edge/smoke.mjs <base-url>
//   SMOKE_SKIP_ALARM=1 node apps/edge/smoke.mjs <base-url>     skip the alarm hand-over (the hold is the default 10 minutes)
// For the alarm check, start the Worker with a short hold:  wrangler dev --port 8787 --var BATON_HOLD_MS:3000
// Exit code 0 only if every check passes. No dependencies: Node 24 and fetch.

const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("usage: node apps/edge/smoke.mjs <base-url>   e.g. http://127.0.0.1:8787");
  process.exit(2);
}
const skipAlarm = process.env.SMOKE_SKIP_ALARM === "1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Math.random().toString(36).slice(2, 8);
const token = `deploy:smoke-${run}`;
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const status = async () => (await fetch(`${base}/baton/api/status?token=${encodeURIComponent(token)}`)).json();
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

await check("the page is HTML and loads the .js entry", async () => {
  const res = await fetch(base + "/");
  expect(res.status === 200 && /text\/html/.test(res.headers.get("content-type") ?? ""), `got ${res.status} ${res.headers.get("content-type")}`);
  expect((await res.text()).includes("/src/client/main.js"), "the page does not load /src/client/main.js");
});

await check("a module is served with a JavaScript content type", async () => {
  const res = await fetch(base + "/src/client/main.js");
  const type = res.headers.get("content-type") ?? "";
  expect(res.status === 200 && /javascript/.test(type), `got ${res.status} ${type}`);
  expect(!/from\s*["'][^"']+\.ts["']/.test(await res.text()), "an import still points at a .ts file");
});

await check("the face model is served from this origin", async () => {
  const res = await fetch(base + "/models/face_landmarker.task");
  expect(res.status === 200, `got ${res.status}`);
  expect((await res.arrayBuffer()).byteLength > 1_000_000, "the model is smaller than 1 MB");
});

await check("the MediaPipe wasm is served as application/wasm", async () => {
  const res = await fetch(base + "/mediapipe/wasm/vision_wasm_internal.wasm");
  expect(res.status === 200 && /application\/wasm/.test(res.headers.get("content-type") ?? ""), `got ${res.status} ${res.headers.get("content-type")}`);
  await res.arrayBuffer();
});

await check("/api/state answers for the real ghost", async () => {
  const res = await fetch(`${base}/api/state?me=smoke-${run}`);
  const body = await res.json();
  expect(res.status === 200 && body.token === "noppera" && body.face, `got ${res.status} ${JSON.stringify(body).slice(0, 120)}`);
});

let winner = "";
let loser = "";
await check("two simultaneous takes: one received, one queued", async () => {
  const [a, b] = await Promise.all([
    post("/baton/api/take", { token, as: "ann", key: `ka-${run}` }).then((r) => r.json()),
    post("/baton/api/take", { token, as: "ben", key: `kb-${run}` }).then((r) => r.json()),
  ]);
  expect([a.result, b.result].sort().join() === "queued,received", `got ${JSON.stringify([a, b])}`);
  [winner, loser] = a.result === "received" ? ["ann", "ben"] : ["ben", "ann"];
});

let leftMs = Infinity;
await check("status names the one who received it, with the other queued", async () => {
  const s = await status();
  expect(s.holder === winner && s.state === "held" && s.fence === 0 && s.queue.join() === loser, JSON.stringify(s));
  leftMs = s.leftMs;
});

if (skipAlarm) {
  console.log("skip  the alarm hand-over (SMOKE_SKIP_ALARM=1)");
} else {
  await check("alarm hand-over: at the end of the hold the queued caller is the holder, nobody asked", async () => {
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
