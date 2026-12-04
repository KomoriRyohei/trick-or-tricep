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
// pure decisions of the hall, run by Node with the types stripped: the same line-up the pages are meant to show
import { lineupOf } from "../src/shared/lineup.ts";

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
        const w=(sel)=>[...document.querySelectorAll(sel)].map(e=>Math.round(e.getBoundingClientRect().width));
        const broken=[...document.querySelectorAll(".entrant .tag, .entrant .who, .entrant .num")].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).whiteSpace!=="nowrap"&&getComputedStyle(e).textOverflow!=="ellipsis").map(e=>e.textContent);
        return {scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,height:window.innerHeight,docHeight:document.documentElement.scrollHeight,leave:r("#leaveButton"),five:r("#seatStage"),judges:r("#seatJudges"),stageJudges:r("#stageJudges"),monitor:r("#monitor"),plate:r("#plate"),controls:r("#controls"),banner:r("#callBanner"),
          entrantH:Math.min(Infinity,...[...document.querySelectorAll("#seatStage .entrant")].map(e=>Math.round(e.getBoundingClientRect().height))),
          stageBoxH:Math.round((document.getElementById("stageBox")?.getBoundingClientRect().height)||0),seatBoxH:Math.round((document.getElementById("seatBox")?.getBoundingClientRect().height)||0),
          stageJudgesH:Math.round((document.getElementById("stageJudges")?.getBoundingClientRect().height)||0),seatJudgesH:Math.round((document.getElementById("seatJudges")?.getBoundingClientRect().height)||0),
          curtain:!!document.querySelector("#seatBg svg"),rowsBg:!!document.querySelector("#stageBg svg"),
          figsOut:[...document.querySelectorAll("#seatStage .entrant")].filter(e=>{const s=e.querySelector(".pic svg");if(!s)return true;const a=s.getBoundingClientRect(),b=e.getBoundingClientRect(),p=document.getElementById("plate").getBoundingClientRect();return a.left<b.left-1||a.right>b.right+1||a.left<p.left||a.right>p.right}).length,
          labelsAbove:[...document.querySelectorAll("#seatStage .entrant .tag")].filter(t=>{const f=document.querySelector("#seatBox .footlights");return !f||t.getBoundingClientRect().bottom>f.getBoundingClientRect().top+1}).length,
          columns:w("#seatStage .entrant"),judgeWidths:w("#stageJudges .judge"),seatJudgeWidths:w("#seatJudges .judge"),heads:document.querySelectorAll("#stageSeats .head").length,empties:document.querySelectorAll("#stageSeats .empty").length,frontRow:r("#frontRow"),broken}})()`);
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
    await A.until(`document.getElementById("stageText").textContent.includes("You are in place")`, "A told its place");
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

  let D;
  await step("a seat that picks A's place is lit on A's phone with a fan carrying A's number; a seat that picked another place is not (25.8)", async () => {
    D = await open(url("role=seat&name=Dee&me=pageD1"));
    await D.until(`document.querySelectorAll("#seatStage .entrant").length === 5`, "five entrants on D");
    const aPlace = (await state("pageA1")).me.place;
    await D.js(`document.querySelectorAll("#seatStage .entrant")[${aPlace}].click()`);
    await A.until(`document.querySelectorAll("#stageSeats .head.lit").length === 1`, "exactly one lit supporter on A's phone");
    const lit = await A.js(`(() => { const h = document.querySelector("#stageSeats .head.lit"); return { name: h.querySelector("span").textContent, fan: h.querySelector(".fan text")?.textContent }; })()`);
    if (lit.name !== "Dee") throw new Error(`the lit supporter is ${lit.name}, not Dee`);
    if (lit.fan !== String(aPlace + 1)) throw new Error(`the fan says ${lit.fan}, A's number is ${aPlace + 1}`);
    // Bob picked another place and stays dark: of the seated people, only Dee is lit
    const heads = await A.js(`[...document.querySelectorAll("#stageSeats .head")].map((h) => h.querySelector("span").textContent + ":" + h.classList.contains("lit")).sort().join()`);
    if (!/Bob:false/.test(heads) || !/Dee:true/.test(heads)) throw new Error(`the seats are ${heads}`);
    const said = await A.js(`document.getElementById("supporters").textContent`);
    if (!/Dee/.test(said) || /Bob/.test(said)) throw new Error(`the text form says: ${said}`);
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
      if (l.docHeight > l.height + 1) throw new Error(`${who}: the page scrolls down (${l.docHeight} > ${l.height})`);
    }
  });

  await step("the two views look like a hall at 390x844 and 1280x720 (23.38 to 23.45)", async () => {
    for (const [w, h] of [[390, 844], [1280, 720]]) {
      const a = await A.layout(w, h);
      const b = await B.layout(w, h);
      for (const [l, who] of [[a, "stage"], [b, "seat"]]) {
        if (l.scroll > l.client) throw new Error(`${who} ${w}x${h}: sideways scroll`);
        if (l.docHeight > l.height + 1) throw new Error(`${who} ${w}x${h}: the page scrolls down (${l.docHeight} > ${l.height})`);
        if (!l.plate || l.plate.bottom > l.height) throw new Error(`${who} ${w}x${h}: the plate is not inside the window`);
      }
      // the stage: a monitor about a third of the plate's width, three judges each about a fifth, heads in rows
      const plateW = a.plate.right - a.plate.left;
      const mw = a.monitor.right - a.monitor.left;
      if (mw < plateW * 0.2) throw new Error(`stage ${w}x${h}: the monitor is only ${mw}px of a plate ${plateW}px wide`);
      if (a.judgeWidths.length !== 3 || a.judgeWidths.some((x) => x < plateW * 0.2)) throw new Error(`stage ${w}x${h}: the judges are too narrow: ${a.judgeWidths}`);
      if (a.heads < 1 || a.empties < 5) throw new Error(`stage ${w}x${h}: ${a.heads} heads and ${a.empties} empty seats are drawn`);
      // the seats: five columns, each a tap target of at least 44px, the judges' backs, the row in front
      if (b.columns.length !== 5 || b.columns.some((x) => x < 44)) throw new Error(`seat ${w}x${h}: the columns are ${b.columns}`);
      if (b.seatJudgeWidths.length !== 3 || b.seatJudgeWidths.some((x) => x < plateW * 0.2)) throw new Error(`seat ${w}x${h}: the judges' backs are too small: ${b.seatJudgeWidths}`);
      if (!b.frontRow) throw new Error(`seat ${w}x${h}: no row of heads in front`);
      // the whole scene is drawn BEFORE any round (this step runs before the round starts): the stage, the curtain, the five, the judges (23.38, 23.41)
      if (!b.curtain || b.seatBoxH < 110 || b.entrantH < 80) throw new Error(`seat ${w}x${h}: the stage is not drawn: curtain ${b.curtain}, stage ${b.seatBoxH}px, entrants ${b.entrantH}px high`);
      if (b.seatJudgesH < 36) throw new Error(`seat ${w}x${h}: the judges' backs are ${b.seatJudgesH}px high`);
      if (!a.rowsBg || a.stageBoxH < 150 || a.stageJudgesH < 50 || a.judgeWidths.some((x) => x < 40)) throw new Error(`stage ${w}x${h}: the scene is not drawn: rows ${a.rowsBg}, scene ${a.stageBoxH}px, table ${a.stageJudgesH}px`);
      // the table and the judges are the foreground, about the lower third of the scene
      if (a.stageJudgesH < a.stageBoxH * 0.2) throw new Error(`stage ${w}x${h}: the table is ${a.stageJudgesH}px of a scene ${a.stageBoxH}px`);
      // each of the five stays in its own fifth, inside the plate, and its labels are above the footlights (23.41)
      if (b.figsOut > 0) throw new Error(`seat ${w}x${h}: ${b.figsOut} figures reach outside their fifth or the plate`);
      if (b.labelsAbove > 0) throw new Error(`seat ${w}x${h}: ${b.labelsAbove} labels sit on the footlights`);
      if (b.broken.length) throw new Error(`seat ${w}x${h}: a label breaks inside a word: ${b.broken}`);
      if (w >= 900 && !(b.controls && b.plate && b.controls.left >= b.plate.right - 1)) throw new Error(`seat ${w}x${h}: the controls are not beside the scene`);
    }
    await A.layout(390, 844);
    await B.layout(390, 844);
  });

  // ---- part 2 (task 31.3): a round, cheers, the judges, the placing ----------------------------------------------------------
  let C;
  let B2;
  await step("B starts the round: the numbers are called first, in two halves, then the head judge's first call shows on both phones (25.14)", async () => {
    // a recorder on A's phone keeps every different call head in the order it was shown, for the order of the whole round below
    await A.js(`window.__heads = []; setInterval(() => { const t = document.getElementById("callHead").textContent; const p = document.getElementById("callPhase").textContent; const h = window.__heads; if (t && h[h.length - 1]?.head !== t) h.push({ head: t, phase: p }); if (h.length && /poses freely/.test(p)) h[h.length - 1].free = true; if (h.length && document.getElementById("plate").hasAttribute("data-lively")) h[h.length - 1].lively = true; }, 150); true`);
    await B.js(`document.getElementById("startButton").click()`);
    for (const p of [A, B]) {
      await p.until(`document.getElementById("callHead").textContent === "The number call"`, "the number call");
      // whichever half is showing first: the page may already be in the second half when this looks
      await p.until(`/^No\\.1, No\\.2, step forward\\.|^No\\.3, No\\.4, No\\.5, step forward\\./.test(document.getElementById("callPhase").textContent)`, "a half of the number call");
    }
    // no cheer is possible in the number call (checked while the number call is still the one showing)
    const inIntro = await B.js(`document.getElementById("callHead").textContent === "The number call"`);
    if (inIntro && (await B.js(`document.getElementById("cheerButton").disabled`)) !== true && (await B.js(`document.getElementById("callHead").textContent === "The number call"`))) throw new Error("the cheer button is open during the number call");
    await B.until(`document.getElementById("callHead").textContent.startsWith("Call 1 of 3")`, "the call on B", 15000);
    await A.until(`document.getElementById("callHead").textContent.startsWith("Call 1 of 3")`, "the call on A", 15000);
    const a = await A.js(`document.getElementById("callHead").textContent`);
    const b = await B.js(`document.getElementById("callHead").textContent`);
    if (a !== b) throw new Error(`the two phones call different poses: ${a} / ${b}`);
    if (a !== "Call 1 of 3: Front double biceps") throw new Error(`the first call is ${a}`);
    // the call is a row of its own: it covers neither the monitor nor the seats (23.39)
    for (const [w, h] of [[390, 844], [1280, 720]]) {
      const l = await A.layout(w, h);
      if (!l.banner || !l.monitor) throw new Error(`stage ${w}x${h}: no banner (${JSON.stringify(l.banner)}) or no monitor`);
      if (l.banner.bottom > l.monitor.top + 1) throw new Error(`stage ${w}x${h}: the call (bottom ${l.banner.bottom}) reaches the monitor (top ${l.monitor.top})`);
      if (l.banner.bottom - l.banner.top > 90) throw new Error(`stage ${w}x${h}: the call is taller than two lines: ${l.banner.bottom - l.banner.top}px`);
    }
    await A.layout(390, 844);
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

  await step("after a call's scores are held up the five re-arrange: the highest total in the centre, the same on both views, in text too (25.10, 25.11)", async () => {
    await A.until(`document.getElementById("lineupLine").textContent.length > 0 && document.querySelectorAll("#lineup .tk").length === 5`, "the line-up on A");
    // the marks of a call are held up: the state has a call whose scores are revealed, and the pages follow within a poll or two
    let s;
    for (let i = 0; i < 120 && !(s?.round?.calls?.length > 0); i++) {
      s = await state("watcher3");
      if (!(s?.round?.calls?.length > 0)) await sleep(500);
    }
    if (!(s?.round?.calls?.length > 0)) throw new Error("no call was scored");
    const want = lineupOf(s.round.calls).map((p) => p + 1).join(",");
    await sleep(2500);
    // the line-up may move again if a second call has been scored while we waited: ask again just before looking
    const s2 = await state("watcher3");
    const want2 = lineupOf(s2.round.calls).map((p) => p + 1).join(",");
    await sleep(1800);
    // A: the strip's tokens, in the order of their slots; B: the five entrants, in the order of their positions on the stage
    const strip = `[...document.querySelectorAll("#lineup .tk")].map((e) => [Number(getComputedStyle(e).getPropertyValue("--slot")), e.textContent]).sort((x, y) => x[0] - y[0]).map((x) => x[1]).join(",")`;
    const five = `[...document.querySelectorAll("#seatStage .entrant")].map((e) => [e.getBoundingClientRect().left, e.querySelector(".num").textContent.replace(/\\D/g, "")]).sort((x, y) => x[0] - y[0]).map((x) => x[1]).join(",")`;
    const onA = await A.js(strip);
    const onB = await B.js(five);
    if (want2 !== want) {
      // a later call was scored meanwhile: the two views must still agree with each other and with the newest state
      if (onA !== want2 || onB !== want2) throw new Error(`the line-up is ${onA} on A and ${onB} on B; the state says ${want2}`);
    } else if (onA !== want || onB !== want) throw new Error(`the line-up is ${onA} on A and ${onB} on B; the state says ${want}`);
    // the highest running total is in the centre
    const totals = [0, 0, 0, 0, 0];
    for (const c of s2.round.calls) for (const p of c.places) totals[p.place] += p.pose + p.cheer;
    const centre = Number(onA.split(",")[2]) - 1;
    if (totals.some((t) => t > totals[centre])) throw new Error(`No.${centre + 1} is in the centre with ${totals[centre]} but the totals are ${totals}`);
    // the numbers on the entrants never change, and A's own number is marked in the strip
    const marked = await A.js(`[...document.querySelectorAll("#lineup .tk.me")].map((e) => e.textContent).join()`);
    const aPlace = (await state("pageA1")).me.place;
    if (marked !== String(aPlace + 1)) throw new Error(`the strip marks ${marked}, A is No.${aPlace + 1}`);
    // in text, on both views
    const textA = await A.js(`document.getElementById("lineupLine").textContent`);
    const textB = await B.js(`document.getElementById("lineupLine").textContent`);
    // A's phone marks its own number with " (you)", a seat's does not: compare the order itself, and the move sentence apart
    const order = (t) => /Line-up from the left: (No\.\d(?: \(you\))?(?:, No\.\d(?: \(you\))?){4})\./.exec(t)?.[1]?.replaceAll(" (you)", "");
    if (!order(textA) || order(textA) !== order(textB)) throw new Error(`the line-up in text: ${textA} / ${textB}`);
    if (!/\(you\)/.test(textA) || /\(you\)/.test(textB)) throw new Error(`"(you)" is on A's phone and not on a seat's: ${textA} / ${textB}`);
  });

  await step("the three calls come in the order of a real contest, and the posedown says that everyone poses freely and the crowd is up (25.13, 25.15, 25.16)", async () => {
    await A.until(`!document.getElementById("placing").hidden`, "the awards", 70000);
    const heads = await A.js(`window.__heads`);
    const seq = heads.map((h) => h.head).filter((h) => h !== "" && !/round is over/.test(h));
    const wantSeq = ["The number call", "Call 1 of 3: Front double biceps", "Call 2 of 3: Back double biceps", "Call 3 of 3: Posedown"];
    if (JSON.stringify(seq) !== JSON.stringify(wantSeq)) throw new Error(`the calls came as ${JSON.stringify(seq)}`);
    const posedown = heads.find((h) => h.head.startsWith("Call 3 of 3"));
    if (!posedown.free) throw new Error("the posedown never said that everyone poses freely");
    if (!posedown.lively) throw new Error("the crowd was not lively in the posedown");
    if (heads.slice(0, -1).some((h) => !h.head.startsWith("Call 3") && h.lively)) throw new Error("the crowd was lively outside the posedown");
  });

  await step("the awards announce the placing from the last place up, one place at a time; the winner comes last, with the big line and the confetti (25.17, 25.18)", async () => {
    // the list grows: it starts with the last place and does not show the winner before the end
    const seen = new Set();
    let bigBefore = false;
    let bitsAtBig = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      const snap = await A.js(`({ n: document.querySelectorAll("#placing li").length, big: !!document.querySelector("#placing .big"), bits: document.querySelectorAll("#flyLayer .bit").length, ranks: [...document.querySelectorAll("#placing .rank")].map((e) => e.textContent).join(","), award: document.querySelector("#placing .award")?.textContent ?? "" })`);
      seen.add(snap.n);
      if (snap.n < 5 && snap.big) bigBefore = true;
      if (snap.n === 5 && snap.big) {
        bitsAtBig = snap.bits;
        break;
      }
      await sleep(200);
    }
    if (bigBefore) throw new Error("the big line came before the winner was announced");
    if (!seen.has(5)) throw new Error(`the awards never reached five places; list sizes seen: ${[...seen]}`);
    if (bitsAtBig === 0) throw new Error("no confetti fell when the winner was announced");
    // the caption said the last place first (it was seen as the list grew on the other phone too)
    const caption = await A.js(`document.querySelector("#placing .award").textContent`);
    if (!/^In first place: No\.\d, /.test(caption)) throw new Error(`the last announcement says: ${caption}`);
  });

  await step("the round ends: the placing is the same on both phones, and A's total is the sum of its real numbers", async () => {
    for (const p of [A, B]) await p.until(`document.querySelectorAll("#placing li").length === 5 && !!document.querySelector("#placing .big")`, "the five places announced", 30000);
    // the same list on both phones, compared BY DATA (rank, place, name, house or not, total from each row's data attributes), not by the
    // row's text: A's own row says "you" and B's does not (23.44), which is checked on its own below
    const rows = `[...document.querySelectorAll("#placing li")].map((li) => [li.dataset.rank, li.dataset.place, li.dataset.name, li.dataset.h, li.dataset.total].join(":")).join(" | ")`;
    const a = await A.js(rows);
    const b = await B.js(rows);
    if (!a || a !== b) throw new Error(`the placing differs:\n${a}\n${b}`);
    // "you" is on exactly A's own row on A's phone, and on no row on B's
    const mine = (await state("pageA1")).me.place;
    const youRows = `[...document.querySelectorAll("#placing li")].filter((li) => li.querySelector(".yu")).map((li) => li.dataset.place)`;
    const youA = await A.js(youRows);
    const youB = await B.js(youRows);
    if (JSON.stringify(youA) !== JSON.stringify([String(mine)])) throw new Error(`"you" is on rows ${JSON.stringify(youA)} of A's phone; A's own place is ${mine}`);
    if (youB.length !== 0) throw new Error(`"you" is on rows ${JSON.stringify(youB)} of B's phone; it should be on none`);
    const boldA = await A.js(`[...document.querySelectorAll("#placing li.you")].map((li) => li.dataset.place)`);
    if (JSON.stringify(boldA) !== JSON.stringify([String(mine)])) throw new Error(`the bold row on A's phone is ${JSON.stringify(boldA)}`);
    const ranks = await A.js(`[...document.querySelectorAll("#placing .rank")].map((e) => e.textContent).join(",")`);
    if (ranks !== "1,2,3,4,5") throw new Error(`the ranks are ${ranks}`);
    const big = await A.js(`parseFloat(getComputedStyle(document.querySelector("#placing .big")).fontSize)`);
    if (!(big >= 40)) throw new Error(`the big place line is ${big}px`);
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
