// Walk through the one-person demo in headless Chrome, in English or Japanese. No dependencies: Chrome is driven over CDP with Node's WebSocket.
//   node e2e/solo.mjs --lang=en [--base=http://127.0.0.1:5173] [--port=9333]      (the server must be running: `node server.ts`)
// With --lang=en, every step also checks that the page shows no Japanese character at all (text and <title>).
// It TAKES THE REAL GHOST on the server it runs against, so it refuses any --base that is not localhost / 127.0.0.1 unless --allow-remote is given.
// Needs Google Chrome (set CHROME to its path if it is not in the macOS default place). The camera is refused, so no face picture is needed.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copies } from "../src/copy/index.ts";
import { handleWho, sampleWho, whoText } from "../src/copy/who.ts";
import { decodePose } from "../src/face/pose.ts";
import { SLIDER_KEYS, slidersFrom } from "../src/face/sliders.ts";
import { isLocalBase } from "./guard.ts";

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const lang = arg("lang", "en");
if (!(lang in copies)) throw new Error(`--lang must be en or ja, not ${lang}`);
const base = arg("base", "http://127.0.0.1:5173");
// This script TAKES the real ghost on whatever server it runs against (it copies the face, sends its own face off, runs the demo).
// So it runs against this machine only, unless the caller says so on purpose.
if (!isLocalBase(base) && !process.argv.includes("--allow-remote")) {
  console.error(`Refusing to run against ${base}: this script takes the real ghost on that server (it copies the face, sends its own face off and starts the demo).`);
  console.error("It only runs against localhost or 127.0.0.1. Add --allow-remote if you really mean to do that to the server at that address.");
  process.exit(2);
}
const port = arg("port", "9333");
const t = copies[lang];
const who = (code) => whoText(t.names, code);
const JAPANESE = /[぀-ゟ゠-ヿ㐀-䶿一-鿿ｦ-ﾟ]/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), "noppera-e2e-"));
const chrome = spawn(process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--deny-permission-prompts", "--no-first-run", "--mute-audio", "about:blank"], { stdio: "ignore" });

async function open(url) {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    try { target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json(); } catch { /* Chrome is still starting */ }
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
  };
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable");
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const text = async () => (await js(`document.getElementById("msg").textContent+" | "+document.getElementById("sub").textContent+" | score="+document.getElementById("score").textContent`)) ?? "";
  const click = async (label, timeout = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await js(`(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled&&b.offsetParent!==null);if(b){b.click();return true}return false})()`)) return;
      await sleep(150);
    }
    throw new Error(`no button "${label}" on the page; it says: ${await text()}`);
  };
  const until = async (needle, timeout = 25000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if ((await text()).includes(needle)) return; await sleep(150); }
    throw new Error(`never saw "${needle}"; the page says: ${await text()}`);
  };
  const slide = (values) => js(`(()=>{const v=${JSON.stringify(values)};document.querySelectorAll("#sliders input").forEach((el,i)=>{el.value=String(v[i]??0);el.dispatchEvent(new Event("input"))});return document.querySelectorAll("#sliders input").length})()`);
  const list = (selector) => js(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(e=>e.textContent.trim().replace(/\\s+/g," "))`);
  const everything = async () => `${await js("document.title")}\n${await js("document.body.innerText")}`;
  /** Resize the window like a phone (390) or a desktop (1440), and say whether the page scrolls sideways. */
  const sideways = async (width) => {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    return js(`({width:${width},scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,wide:[...document.querySelectorAll("button,h1,#msg,#sub,.world")].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.tagName)})`);
  };
  return { js, text, click, until, slide, list, everything, errors, sideways };
}

const results = [];
let page;
/** Run one step. In English, also fail if any Japanese character is visible afterwards. */
async function step(name, fn) {
  try {
    await fn();
    if (lang === "en") {
      const bad = JAPANESE.exec(await page.everything());
      if (bad) throw new Error(`Japanese on the English page: "${bad[0]}" near "${(await page.everything()).slice(Math.max(0, bad.index - 30), bad.index + 30).replace(/\s+/g, " ")}"`);
    }
    results.push([true, name]);
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push([false, name, error.message]);
    console.log(`FAIL  ${name}: ${error.message}`);
    throw error;
  }
}
const expectThat = (cond, what) => { if (!cond) throw new Error(what); };
const getJson = async (path) => (await fetch(base + path)).json();

const me = `e2e-${lang}-${Date.now()}`;
const sliderValues = (face) => { const s = slidersFrom(decodePose(face.t)); return SLIDER_KEYS.map((k) => s[k]); };
let realBefore;
try {
  const first = await getJson(`/api/state?me=${me}`);
  expectThat(first.face, "the real ghost has no face to copy; restart the server and run again");
  page = await open(`${base}/?me=${me}&lang=${lang}`);

  await step("the page is in the chosen language", async () => {
    await page.until(t.look.inviteMsg);
    expectThat((await page.js("document.documentElement.lang")) === lang, "html lang is not " + lang);
    expectThat((await page.js("document.title")) === t.page.title, "title is not translated");
  });
  await step("camera refused: switches to sliders by itself", async () => {
    await page.click(t.button.imitateCam);
    await page.until(t.imitate.handMsg, 15000);
  });
  await step("copy the first face and take the ghost", async () => {
    expectThat((await page.slide(sliderValues(first.face))) === 7, "expected seven sliders");
    await sleep(300);
    await page.click(t.button.go);
    await page.until(t.judge.wonMsg);
  });
  await step("a blank face is refused", async () => {
    await page.click(t.button.chooseFace);
    await page.until(t.lend.handMsg);
    await page.slide([0, 0, 0, 0, 0, 0, 0]);
    await page.click(t.button.sendOff);
    await page.until(t.lend.plainMsg);
  });
  await step("send your own face off", async () => {
    await page.click(t.button.retry);
    await page.until(t.lend.handMsg);
    await page.slide([0, -1, 0, 1, 0, 0.9, 0.6]);
    await page.click(t.button.sendOff);
    await page.until(t.holder.msg);
    realBefore = await getJson(`/api/state?me=${me}`);
  });
  await step("fast-forward: the demo banner shows", async () => {
    await page.click(t.button.fastForward);
    // Up to 8 seconds: on a real network the answer takes longer than on localhost.
    let shown = false;
    for (let i = 0; i < 32 && !shown; i++) {
      await sleep(250);
      shown = await page.js(`!document.getElementById("banner").hidden`);
    }
    expectThat(shown, "the demo banner is not shown");
  });
  await step("three sample visitors are turned away, then the ghost is taken", async () => {
    await page.until(t.holder.lostMsg, 40000);
    const notices = await page.list("#notices li");
    expectThat(notices.length === 4, `expected 4 notices, got ${notices.length}: ${JSON.stringify(notices)}`);
    for (const [city, handle] of [["nairobi", 2], ["lisbon", 4], ["toronto", 5]]) {
      expectThat(notices.some((n) => n.includes(who(sampleWho(city, handle)))), `no notice names ${who(sampleWho(city, handle))}`);
    }
    expectThat(notices[0].includes(who(sampleWho("seoul", 3))), `the newest notice should name ${who(sampleWho("seoul", 3))}: ${notices[0]}`);
  });
  await step("past holders: my own row is there", async () => {
    const rows = await page.list("#reigns tr");
    expectThat(rows.length === 2, `expected 2 rows, got ${JSON.stringify(rows)}`);
    expectThat(rows.some((r) => r.includes(who(handleWho(me)))), `no row for ${who(handleWho(me))}: ${JSON.stringify(rows)}`);
    expectThat(rows.some((r) => r.includes(who(sampleWho("seoul", 3)))), "no row for the one who took it");
  });
  await step("go and take it back", async () => {
    await page.click(t.button.takeBack);
    await page.until(t.look.inviteMsg);
    await page.click(t.button.imitateHand);
    await page.until(t.imitate.handMsg);
    await page.slide([-0.8, 0, 0, -0.8, 0.6, 0, 0]);
    await sleep(300);
    await page.click(t.button.go);
    await page.until(t.judge.wonMsg);
  });
  await step("the real ghost was not touched by the demo", async () => {
    const real = await getJson(`/api/state?me=${me}`);
    expectThat(real.reign === realBefore.reign && real.isHolder && real.turnedAway === realBefore.turnedAway && real.reigns.length === realBefore.reigns.length, `the real ghost changed: ${JSON.stringify([realBefore.reign, real.reign])}`);
  });
  await step("the page does not scroll sideways at 390 px and at 1440 px, and no button or line is clipped", async () => {
    for (const width of [390, 1440]) {
      const r = await page.sideways(width);
      expectThat(r.scroll <= r.client, `at ${width} px the page is ${r.scroll} px wide in a ${r.client} px window`);
      expectThat(r.wide.length === 0, `at ${width} px these are clipped: ${r.wide.join(", ")}`);
    }
  });
  await step("no error on the page", async () => expectThat(page.errors.length === 0, JSON.stringify(page.errors)));
} catch {
  /* already reported by step() */
} finally {
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* the profile is in the temp folder anyway */ }
}

const failed = results.filter((r) => !r[0]);
console.log(`\nsolo e2e (${lang}): ${results.length - failed.length}/${results.length} steps passed${failed.length ? `; failed at "${failed[0][1]}": ${failed[0][2]}` : ""}`);
process.exit(failed.length || results.length < 10 ? 1 : 0);
