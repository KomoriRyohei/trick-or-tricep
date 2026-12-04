// Play the hall in headless Chrome with several pages in ONE contest, driven over CDP with Node's WebSocket. No dependencies.
//   node e2e/hall.mjs [--base=http://127.0.0.1:5174] [--port=9445] [--path=/hall]
// The server must be running (`node server.ts`, or wrangler dev). Every step happens in a contest THIS SCRIPT makes itself
// (a random id). There is no world any more, so simulated athletes (?role=stage&pose=auto) and typed cheers are allowed anywhere; the
// record marks them. The microphone and the camera are never opened.
// Part 1 (task 31.2): A steps on stage, B takes a seat and sees A among the five with house entrants labelled; two pages claim one
// place at once and exactly one gets it; A closes and the house fills the place within the lease; layout at 390x844; no console errors.
// Rounds, cheers and the placing come with part 2 (task 31.3).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = arg("base", "http://127.0.0.1:5174").replace(/\/+$/, "");
const port = arg("port", "9445");
const path = arg("path", "/");
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const contest = Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
if (!/^[a-z0-9]{4,12}$/.test(contest)) throw new Error("the e2e contest id must be a valid contest id");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;
const url = (query) => `${base}${path}?c=${contest}&${query}`;

const profile = mkdtempSync(join(tmpdir(), "hall-e2e-"));
const chrome = spawn(process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--deny-permission-prompts", "--no-first-run", "--mute-audio", "about:blank"], { stdio: "ignore" });

const pages = [];
async function open(target0) {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    // The page is made blank first, so that the visibility override below is in place before any script of the page runs.
    try { target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(); } catch { /* Chrome is still starting */ }
  }
  if (!target) throw new Error("Chrome did not start");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error: " + d.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(`log: ${d.params.entry.text} ${d.params.entry.url ?? ""}`);
  };
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  // WHY: headless Chrome hides every tab but the newest, and the hall stops polling (and stops the camera) while its tab is hidden
  // (requirements 23.18, 23.32). A real phone with the screen on is visible. In this script several pages play at once, so each one is
  // told that it is visible, from its first script on. The page's own rule (stop while hidden) is checked by the unit tests of `hallPollMs`.
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });`,
  });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.navigate", { url: target0 });
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const until = async (expression, what, timeout = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await js(`Boolean(${expression})`)) return;
      await sleep(150);
    }
    throw new Error(`never saw: ${what}. The status says: ${await js(`document.getElementById("status")?.textContent`)}`);
  };
  const page = {
    js, until, errors, send,
    close: () => fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => undefined),
    /** The names written on the five (the `.who` line of each), in place order. Only what a person sees. */
    names: () => js(`[...document.querySelectorAll("#seatStage .entrant .who")].map(e=>e.textContent)`),
    tags: () => js(`[...document.querySelectorAll("#seatStage .entrant .tag")].map(e=>e.textContent)`),
    layout: async (width, height) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      return js(`(()=>{const r=(sel)=>{const e=document.querySelector(sel);if(!e||e.hidden||e.offsetParent===null)return null;const b=e.getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom),left:Math.round(b.left),right:Math.round(b.right)}};
        return {scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,height:window.innerHeight,leave:r("#leaveButton"),five:r("#seatStage"),judges:r("#seatJudges"),stageJudges:r("#stageJudges"),monitor:r("#monitor"),plate:r("#plate")}})()`);
    },
  };
  pages.push(page);
  return page;
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push([true, name]);
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push([false, name, error.message]);
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
}
const claim = (me, key, place) => fetch(`${base}/api/hall/step?c=${contest}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ me, key, kind: "mummy", name: me, place, simulated: true }) }).then((r) => r.json());
const state = (me) => fetch(`${base}/api/hall/state?c=${contest}&me=${me}`).then((r) => r.json());

let A;
let B;
try {
  await step("a page opened with no contest makes one, puts it in the address and shows the link to share (23.1)", async () => {
    const fresh = await open(`${base}${path}`);
    await fresh.until(`/^\\?c=[a-z0-9]{4,12}$/.test(location.search)`, "a contest id in the address");
    await fresh.until(`document.getElementById("shareLink").textContent.includes("?c=")`, "the link to share");
    const chooser = await fresh.js(`[document.getElementById("stageButton").textContent, document.getElementById("seatButton").textContent, document.getElementById("copyButton").textContent].join("|")`);
    if (chooser !== "Step on stage|Take a seat|Copy the link") throw new Error(`the chooser says ${chooser}`);
    const inputs = await fresh.js(`document.querySelectorAll("input, textarea").length`);
    if (inputs !== 1) throw new Error(`the page has ${inputs} text fields; the name field must be the only one`);
    await fresh.close();
  });

  await step("A steps on stage with a simulated pose, as the werewolf suit, on the first free place", async () => {
    A = await open(url("role=stage&pose=auto&acc=80&kind=werewolf&name=Ann&me=pageA1"));
    await A.until(`!document.getElementById("stageView").hidden && document.getElementById("monitor").hidden === false`, "A on stage with a monitor");
    await A.until(`document.getElementById("stageText").textContent.includes("You are on place")`, "A told its place");
    const a = await A.js(`document.getElementById("stageText").textContent`);
    if (!/no picture ever does/.test(a)) throw new Error(`the stage page does not say what leaves the phone: ${a}`);
  });

  await step("B takes a seat and sees A's costume among the five, with the house entrants labelled", async () => {
    B = await open(url("role=seat&name=Bob&me=pageB1"));
    await B.until(`document.querySelectorAll("#seatStage .entrant").length === 5 && [...document.querySelectorAll("#seatStage .entrant .who")].every(e=>e.textContent.length>0)`, "five entrants drawn");
    const names = await B.names();
    const tags = await B.tags();
    if (!names.includes("Ann")) throw new Error(`B does not see Ann among ${JSON.stringify(names)}`);
    const house = tags.filter((t) => t === "house").length;
    if (house !== 4) throw new Error(`expected four house entrants, saw ${house}: ${JSON.stringify(tags)}`);
    const aria = await B.js(`document.querySelector("#seatStage .entrant").getAttribute("aria-label")`);
    if (!/^Number 1,/.test(aria)) throw new Error(`the first entrant has no text form: ${aria}`);
  });

  await step("A sees B in the seats, with the name", async () => {
    await A.until(`[...document.querySelectorAll("#stageSeats .head span")].some(e=>e.textContent==="Bob")`, "Bob among the seats on A's screen");
  });

  await step("A's joint numbers reach the seats: 24 whole numbers and a tilt, nothing else", async () => {
    let pose = null;
    for (let i = 0; i < 30 && !pose; i++) {
      pose = (await state("watcher2")).places[0].pose;
      if (!pose) await sleep(500);
    }
    if (!pose) throw new Error("no pose reached the seats");
    if (JSON.stringify(Object.keys(pose).sort()) !== '["pts","tilt"]') throw new Error(`extra keys in the pose: ${Object.keys(pose)}`);
    if (pose.pts.length !== 24 || !pose.pts.every((n) => Number.isInteger(n) && n >= 0 && n <= 100)) throw new Error("the pose is not 24 whole numbers in 0..100");
    const house = (await state("watcher2")).places.filter((p) => p.house && p.pose !== null);
    if (house.length) throw new Error("a house entrant has a relayed pose");
  });

  await step("B picks a favourite by tapping one of the five", async () => {
    await B.js(`document.querySelectorAll("#seatStage .entrant")[1].click()`);
    await B.until(`document.getElementById("plateText").textContent.includes("number 2")`, "the favourite said in text");
    const pressed = await B.js(`document.querySelectorAll("#seatStage .entrant")[1].getAttribute("aria-pressed")`);
    if (pressed !== "true") throw new Error("the tapped entrant is not marked pressed");
  });

  await step("two requests for one place at once: exactly one is placed, the other is offered a free place", async () => {
    const both = await Promise.all([claim("racer1", "kr1", 4), claim("racer2", "kr2", 4)]);
    const results2 = both.map((b) => b.result).sort();
    if (JSON.stringify(results2) !== JSON.stringify(["placed", "taken"])) throw new Error(`got ${JSON.stringify(both)}`);
    const taken = both.find((b) => b.result === "taken");
    if (typeof taken.offered !== "number" || taken.offered === 4) throw new Error(`no free place offered: ${JSON.stringify(taken)}`);
  });

  await step("the layout at 390x844 on both views: nothing scrolls sideways and the main control is on the first screen", async () => {
    for (const [p, who] of [[A, "stage"], [B, "seat"]]) {
      const l = await p.layout(390, 844);
      if (l.scroll > l.client) throw new Error(`${who}: the page scrolls sideways (${l.scroll} > ${l.client})`);
      if (!l.leave || l.leave.bottom > l.height) throw new Error(`${who}: the leave button is not on the first screen: ${JSON.stringify(l.leave)}`);
      if (who === "seat" && (!l.five || l.five.bottom > l.height)) throw new Error(`seat: the five are not on the first screen: ${JSON.stringify(l.five)}`);
      if (who === "stage" && (!l.stageJudges || l.stageJudges.bottom > l.height)) throw new Error(`stage: the judges' table is not on the first screen`);
    }
  });

  // ---- part 2 (task 31.3): a round, cheers, the judges, the placing ----------------------------------------------------------
  let C;
  let B2;
  await step("B starts the round: the head judge's call shows on both phones", async () => {
    await B.js(`document.getElementById("startButton").click()`);
    await B.until(`document.getElementById("callHead").textContent.startsWith("Call 1 of 3")`, "the call on B");
    await A.until(`document.getElementById("callHead").textContent.startsWith("Call 1 of 3")`, "the call on A");
    const a = await A.js(`document.getElementById("callHead").textContent`);
    const b = await B.js(`document.getElementById("callHead").textContent`);
    if (a !== b) throw new Error(`the two phones call different poses: ${a} / ${b}`);
  });

  await step("B cheers for A (typed): the cheer shows on A's screen with B's name", async () => {
    B2 = await open(url("role=seat&name=Bob&me=pageB1&say=" + enc("Nice wings! I can see the sky through your back! Hollow bones, zero percent body!") + "&loud=80&for=1"));
    await A.until(`document.getElementById("cheerLog").textContent.includes("Bob")`, "Bob's cheer in A's log", 15000);
  });

  await step("C takes a seat and cheers for a house entrant: it shows, and does not add to A", async () => {
    C = await open(url("role=seat&name=Cy&me=pageC1&say=" + enc("Nice wings! I can see the sky through your back! Hollow bones, zero percent body!") + "&loud=60&for=2"));
    await B.until(`document.getElementById("cheerLog").textContent.includes("Cy")`, "Cy's cheer on B", 15000);
  });

  await step("the judges react first, then hold up their marks, on both phones", async () => {
    for (const p of [A, B]) {
      await p.until(`document.querySelector(".judges").dataset.phase === "react"`, "the judges reacting", 20000);
      await p.until(`document.getElementById("marksLine").textContent.includes("Judge Mirror")`, "the marks held up", 20000);
    }
  });

  await step("the round ends: the placing is the same on both phones, and A's total is the sum of its real numbers", async () => {
    for (const p of [A, B]) await p.until(`!document.getElementById("placing").hidden`, "the placing", 70000);
    const a = await A.js(`document.querySelector("#placing ol").textContent`);
    const b = await B.js(`document.querySelector("#placing ol").textContent`);
    if (a !== b) throw new Error(`the placing differs:\n${a}\n${b}`);
    const s = await state("pageB1");
    const entry = s.round.placing.find((e) => e.place === 0);
    const cheers = s.round.cheers.filter((c) => c.place === 0).reduce((n, c) => n + c.total, 0);
    // A reported 80 in the hold of each call; the cheers that landed on place 0 are the only others
    if (entry.real !== 80 * 3 + cheers) throw new Error(`A's real total ${entry.real} is not 3 x 80 + cheers ${cheers}`);
    if (entry.total !== entry.real + entry.staged) throw new Error("total is not real + staged");
    if (s.round.placing.filter((e) => e.house).some((e) => e.real !== 0)) throw new Error("a house entrant has a real number");
    if (!/staged/.test(await A.js(`document.getElementById("placing").textContent`))) throw new Error("the placing does not say what is staged");
  });

  await step("A closes: within the lease the house fills the place, and B sees it", async () => {
    await A.close();
    // the lease is 10 s; B polls every 5 s while nothing runs
    const t0 = Date.now();
    let freed = false;
    while (Date.now() - t0 < 30_000 && !freed) {
      const s = await state("watcher1");
      freed = !s.places.some((p) => p.name === "Ann");
      if (!freed) await sleep(1000);
    }
    if (!freed) throw new Error("Ann's place was not given back to the house within 30 seconds");
    await B.until(`!(document.querySelectorAll("#seatStage .entrant .who")[0].textContent === "Ann")`, "B's screen to show the house on that place", 15000);
  });

  await step("no console errors on any page", async () => {
    const all = pages.flatMap((p) => p.errors);
    if (all.length) throw new Error(all.join(" | "));
  });
} finally {
  chrome.kill();
  rmSync(profile, { recursive: true, force: true });
}
const failed = results.filter((r) => !r[0]);
console.log(`\n${results.length - failed.length} of ${results.length} steps passed (contest ${contest})`);
process.exit(failed.length ? 1 : 0);
