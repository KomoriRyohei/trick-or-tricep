// Play Bone Classic in headless Chrome, with typed shouts (?say=), driven over CDP with Node's WebSocket. No dependencies.
//   node e2e/play.mjs [--base=http://127.0.0.1:5174] [--port=9444]       (the server must be running: `node server.ts`, or wrangler dev)
// It may be run against the public site: every step happens in an arena that THIS SCRIPT names itself, e2e-<random>, never "world",
// and a typed shout is refused by the server in the world arena anyway. It has no option to choose the arena.
// Needs Google Chrome (set CHROME to its path if it is not in the macOS default place). The microphone is never opened: ?say= sends typed text.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = arg("base", "http://127.0.0.1:5174").replace(/\/+$/, "");
const port = arg("port", "9444");
const run = Math.random().toString(36).slice(2, 8);
const arena = `e2e-${run}`;
if (arena === "world" || !/^e2e-[a-z0-9]+$/.test(arena)) throw new Error("the e2e arena must be e2e-<random>");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;
const SHOUT = "Nice wings! I can see the sky through your back! Hollow bones, zero percent body!";

const profile = mkdtempSync(join(tmpdir(), "bone-e2e-"));
const chrome = spawn(process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--deny-permission-prompts", "--no-first-run", "--mute-audio", "about:blank"], { stdio: "ignore" });

const pages = [];
async function open(url) {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    try { target = await (await fetch(`http://127.0.0.1:${port}/json/new?${enc(url)}`, { method: "PUT" })).json(); } catch { /* Chrome is still starting */ }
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
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const until = async (expression, what, timeout = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await js(`Boolean(${expression})`)) return;
      await sleep(150);
    }
    throw new Error(`never saw: ${what}. The status says: ${await js(`document.getElementById("status")?.textContent`)}`);
  };
  const text = (id) => js(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const page = {
    js, until, text, errors,
    /** Wait for the page to have read the state once (the belt line no longer says it is reading). */
    ready: () => until(`document.getElementById("beltLine").textContent !== "Reading the belt…" && document.getElementById("preface").hidden`, "the page to be ready"),
    setName: (name) => js(`(()=>{const el=document.getElementById("name");el.value=${JSON.stringify(name)};el.dispatchEvent(new Event("change"));return true})()`),
    press: () => js(`document.getElementById("micButton").click()`),
    /** Wait for the score to have counted up, and read what the page shows. */
    result: async () => {
      await until(`!document.getElementById("result").hidden && (()=>{const m=/Score (\\d+)\\./.exec(document.getElementById("resultSummary").textContent);return m && document.getElementById("total").textContent===m[1]})()`, "the result with its score counted up");
      return js(`(()=>{const n=(id)=>Number(document.getElementById(id).textContent);return {total:n("total"),bite:n("pBite"),form:n("pForm"),fit:n("pFit"),volume:n("pVolume"),judge:document.getElementById("judgeLine").textContent,belt:document.getElementById("beltResult").textContent,link:document.getElementById("challengeLink").hidden?null:document.getElementById("challengeLink").getAttribute("href"),beltLine:document.getElementById("beltLine").textContent}})()`);
    },
    sideways: async (width, height) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      // Where everything that must be on the first screen is, without scrolling.
      return js(`(()=>{const r=(sel)=>{const e=document.querySelector(sel);if(!e||e.hidden||e.offsetParent===null&&getComputedStyle(e).position!=="fixed")return null;const b=e.getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom),left:Math.round(b.left),right:Math.round(b.right),height:Math.round(b.height)}};
        return {width:${width},scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,height:window.innerHeight,
          beltLine:r("#beltLine"),poseName:r("#poseName"),card:r("#card"),smug:r("#smug"),skeleton:r("#skeleton svg"),stage:r("#stage"),controls:r("#controls"),status:r("#status"),name:r("#name"),button:r("#micButton"),
          total:r("#total"),parts:r("#parts"),judge:r("#judgeLine"),
          wide:[...document.querySelectorAll("button,h1,#status,#beltLine,#challenge")].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.tagName)}})()`);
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
    console.log(`FAIL  ${name}: ${error.message}`);
    throw error;
  }
}
const expectThat = (cond, what) => { if (!cond) throw new Error(what); };
const url = (me, extra = "") => `${base}/?arena=${arena}&me=${me}${extra}`;
const stateOf = async () => (await fetch(`${base}/api/state?arena=${arena}&me=e2e-viewer`)).json();
/** A call about the OWN flaw of each kind (the page's how-to examples), so no step sends a skeleton's line to a wolf (requirements 22.1). */
const CALLS = {
  skeleton: SHOUT,
  mummy: "Unwrap one arm, we still can't see a bicep! Four thousand years of cardio, all of it linen!",
  werewolf: "Nice fur! The razor gave up! Full moon pump, the coat hides every vein!",
  monster: "Two arms, two sizes, zero refunds! Nice seams, the left arm is a loan!",
};
/** The call for the kind on stage right now, read from /api/state. */
const shoutNow = async () => CALLS[(await stateOf()).contestant?.kind] ?? SHOUT;
/** The kind on stage, read from the text alternative ("The mummy strikes the pose: ..."), or null. Nothing here assumes a skeleton. */
const kindOfLabel = (label) => /^The (skeleton|mummy|werewolf|monster) strikes the pose/.exec(label ?? "")?.[1] ?? null;

let first;
let target;
try {
  console.log(`arena ${arena} on ${base}`);

  await step("the preface shows, says the words, and can be skipped", async () => {
    first = await open(url(`ann-${run}`, `&name=Ann&say=${enc(await shoutNow())}&loud=60`));
    await first.until(`!document.getElementById("preface").hidden`, "the preface");
    expectThat((await first.text("prefaceText")) === "In Japan, crowds shout praise at bodybuilders. Tonight's athletes are all dead. Roast them lovingly.", "the preface says something else");
    await first.js(`document.getElementById("skip").click()`);
    await first.ready();
  });

  await step("the page says it is not the world arena, and shows the privacy words before any use", async () => {
    const note = await first.text("arenaNote");
    expectThat(note.includes(arena) && /not the world arena/.test(note), `arena note: ${note}`);
    const notice = await first.text("notice");
    expectThat(/never receives audio/.test(notice), `notice: ${notice}`);
    expectThat((await first.js(`document.querySelectorAll("input,textarea").length`)) === 1, "the page has a text box besides the name");
  });

  await step("the plate says how to play before the first shout, the figure is drawn (whatever kind is on stage), the footer points nowhere else", async () => {
    const steps = await first.text("howtoSteps");
    expectThat(/1 Take the mic\s*2 Shout a roast \(5 s\)\s*3 Beat the belt/.test(steps), `how-to steps: ${steps}`);
    // The example is written with the first pose from the server: wait for it for a moment.
    let example = "";
    for (let i = 0; i < 20 && !/^“.+”$/.test(example); i++) {
      example = await first.text("howtoExample");
      if (!/^“.+”$/.test(example)) await sleep(200);
    }
    expectThat(/^“.+”$/.test(example), `how-to example: ${example}`);
    expectThat(await first.js(`document.getElementById("howto").hidden === false`), "the how-to is hidden before the first shout");
    expectThat(await first.js(`document.querySelectorAll("#skeleton svg [data-g='head'] ellipse").length > 0 && document.querySelectorAll("#skeleton svg .glow").length === 22`), "the skull or the rib keys are missing");
    expectThat((await first.text("footer")) === "Built with Kiro on One Baton Kit.", `footer: ${await first.text("footer")}`);
    expectThat(await first.js(`document.querySelectorAll("footer a").length === 0`), "the footer links somewhere");
  });

  await step("the plate pins the contestant's card (number, name, death line), agrees with the server, and shows the quirks' regions and a smug line", async () => {
    // the entrance takes 3 seconds; the card is pinned at its end
    await first.until(`getComputedStyle(document.getElementById("card")).opacity === "1"`, "the card to be pinned", 10000);
    let agreed = false;
    for (let attempt = 0; attempt < 3 && !agreed; attempt++) {
      const page = { no: await first.text("cardNumber"), name: await first.text("cardName"), death: await first.text("cardDeath"), smug: await first.text("smug"), label: await first.js(`document.querySelector("#skeleton svg").getAttribute("aria-label")`) };
      const server = (await stateOf()).contestant;
      if (page.no !== `No. ${server.number}` || page.name !== server.name) {
        await sleep(600); // the set changed between the two reads: read both again
        continue;
      }
      agreed = true;
      expectThat(/^No\. \d{1,2}$/.test(page.no) && server.number >= 1 && server.number <= 99, `number card: ${page.no}`);
      expectThat(page.name.length > 0 && /[.!]$/.test(page.death), `name and death line: ${page.name} / ${page.death}`);
      expectThat((await first.js(`document.getElementById("cardLooks")`)) === null, "the quirks are captioned (requirements 19.30)");
      expectThat(page.smug.length > 0, "no smug line");
      expectThat(server.quirks.length >= 2 && server.quirks.length <= 3, `quirks: ${JSON.stringify(server.quirks)}`);
      expectThat(page.label.includes(`Entry number ${server.number}, ${server.name}.`) && page.label.includes("To be seen:"), `text alternative: ${page.label}`);
      const drawn = await first.js(`[...new Set([...document.querySelectorAll("#skeleton svg [data-q]")].map(e=>e.getAttribute("data-q")))]`);
      for (const q of server.quirks) expectThat(drawn.includes(q), `quirk ${q} is not drawn (${drawn.join(",")})`);
      expectThat(drawn.includes("card"), "the number card is not drawn on the contestant");
      const kind = kindOfLabel(page.label);
      expectThat(kind !== null, `the text alternative does not name a kind: ${page.label}`);
      expectThat((await first.js(`document.getElementById("skeleton").getAttribute("data-kind")`)) === kind, "the stage's data-kind does not match the text alternative");
      if (kind !== "skeleton") expectThat(drawn.includes("kind"), `the ${kind}'s own look is not drawn (${drawn.join(",")})`);
      // the quirks are to be seen at a glance on a phone: each at least about 9% of the plate's width (8.5% allowed for rounding)
      const m = await first.sideways(390, 844);
      const plateWidth = m.stage.right - m.stage.left;
      const sizes = await first.js(`(()=>{const out={};for(const q of ${JSON.stringify(server.quirks)}){let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;for(const e of document.querySelectorAll('#skeleton svg [data-q="'+q+'"]')){if(e.tagName==="text")continue;const b=e.getBoundingClientRect();x1=Math.min(x1,b.left);y1=Math.min(y1,b.top);x2=Math.max(x2,b.right);y2=Math.max(y2,b.bottom)}out[q]=Math.max(x2-x1,y2-y1)}return out})()`);
      for (const q of server.quirks) expectThat(sizes[q] >= 0.085 * plateWidth, `quirk ${q} is ${Math.round(sizes[q])} px across on a plate ${plateWidth} px wide at 390x844`);
    }
    expectThat(agreed, "the page's card never agreed with the server's contestant");
  });

  await step("scare me, then make it easy: at 390x844 one bright control, three steps and an example readable, nothing else asks for attention", calmStep);

  await step("press 'Take the mic' with ?say=: the score, the four parts and the judge's line", async () => {
    expectThat((await first.js(`document.getElementById("name").value`)) === "Ann", "?name=Ann did not prefill the name field");
    await first.press();
    const r = await first.result();
    target = r.total;
    expectThat(r.total > 0 && r.total <= 100, `total ${r.total}`);
    expectThat(r.bite <= 45 && r.form <= 15 && r.fit <= 10 && r.volume <= 30, `a part is over its cap: ${JSON.stringify(r)}`);
    expectThat(r.volume === 18, `volume for loud 60 should be 18, got ${r.volume}`);
    expectThat(r.bite + r.form + r.fit + r.volume === r.total, `the parts do not add up: ${JSON.stringify(r)}`);
    expectThat(/“.+” The (AI|house) judge scored it\./.test(r.judge), `judge line: ${r.judge}`);
    expectThat(r.link !== null && r.link.includes(`beat=${r.total}`) && r.link.includes("by=Ann") && r.link.includes(`arena=${arena}`), `challenge link: ${r.link}`);
  });

  await step("the belt moved to the name, with the shout, and the record shows the operations with fence numbers", async () => {
    expectThat(/^Belt: Ann, \d+\. “/.test(await first.text("beltLine")), `belt line: ${await first.text("beltLine")}`);
    expectThat(/You took the belt with/.test(await first.text("beltResult")), "the result does not say the belt was taken");
    const s = await stateOf();
    expectThat(s.belt.name === "Ann" && s.belt.score === target && s.belt.version === 1, JSON.stringify(s.belt));
    const lines = s.record.map((r) => r.text);
    expectThat(lines.some((l) => /^claim: Ann took the microphone \(fence 1\)/.test(l)), `no claim line: ${lines.join(" | ")}`);
    expectThat(lines.some((l) => /typed \(test\)/.test(l)), "the attempt is not marked typed (test)");
    expectThat(lines.some((l) => /^belt: Ann took the belt/.test(l)), "no belt line");
    expectThat(lines.some((l) => /^pass: /.test(l)), "no pass line");
    const shown = await first.js(`[...document.querySelectorAll("#record li")].map(e=>e.textContent)`);
    expectThat(shown.some((l) => /^belt: Ann took the belt/.test(l)), "the record on the page does not show the belt line");
  });

  await step("the challenge link shows the target above the stage; a second visitor with a lower score does not take the belt", async () => {
    const link = (await first.js(`document.getElementById("challengeLink").getAttribute("href")`));
    const second = await open(`${base}${link}&me=bob-${run}&name=Bob&say=${enc(await shoutNow())}&loud=0`);
    await second.until(`!document.getElementById("preface").hidden || document.getElementById("beltLine").textContent !== "Reading the belt…"`, "the page");
    await second.ready();
    const banner = await second.text("challenge");
    expectThat(banner === `Beat ${target}. Set by Ann.`, `challenge banner: ${banner}`);
    expectThat(await second.js(`document.getElementById("challenge").hidden === false`), "the target is hidden");
    await second.press();
    const r = await second.result();
    expectThat(r.total < target, `bob's ${r.total} should be lower than ${target}`);
    expectThat(/The belt stays at/.test(r.belt), `result: ${r.belt}`);
    expectThat(/^Belt: Ann, /.test(r.beltLine), `belt line: ${r.beltLine}`);
    expectThat(/short of/.test(await second.text("challenge")), `banner after: ${await second.text("challenge")}`);
    const s = await stateOf();
    expectThat(s.belt.name === "Ann" && s.belt.score === target && s.belt.version === 1, `the belt moved: ${JSON.stringify(s.belt)}`);
  });

  await step("a third visitor with a higher score takes the belt, and the old champion is in the hall", async () => {
    const third = await open(url(`carl-${run}`, `&beat=${target}&by=Ann&name=Carl&say=${enc(await shoutNow())}&loud=100`));
    await third.ready();
    await third.press();
    const r = await third.result();
    expectThat(r.total > target, `carl's ${r.total} should be higher than ${target}`);
    expectThat(/You took the belt with/.test(r.belt), `result: ${r.belt}`);
    expectThat(/^Belt: Carl, /.test(r.beltLine), `belt line: ${r.beltLine}`);
    expectThat(/You beat/.test(await third.text("challenge")), `banner: ${await third.text("challenge")}`);
    const hall = await third.js(`[...document.querySelectorAll("#hall li")].map(e=>e.textContent)`);
    expectThat(hall.length === 1 && hall[0].startsWith(`Ann, ${target}.`), `hall: ${JSON.stringify(hall)}`);
    const s = await stateOf();
    expectThat(s.belt.name === "Carl" && s.belt.version === 2 && s.belt.score === r.total, JSON.stringify(s.belt));
  });

  let champion;
  await step("a shout that arrives after the 5 seconds is refused, and the record says the microphone had moved on", async () => {
    champion = (await stateOf()).belt;
    const late = await open(url(`dee-${run}`, `&name=Dee&say=${enc(await shoutNow())}&loud=100&wait=6500`));
    await late.ready();
    await late.press();
    await late.until(`/Refused: the microphone had moved on \\(fence \\d+ is stale\\)\\./.test(document.getElementById("status").textContent)`, "the refusal", 25000);
    expectThat(await late.js(`document.getElementById("status").className === "red"`), "the refusal is not red");
    expectThat(await late.js(`document.getElementById("result").hidden`), "a result is shown for a refused shout");
    await late.until(`!document.getElementById("plateNote").hidden && /^Refused: the microphone had moved on/.test(document.getElementById("plateNote").textContent)`, "the red line of refusal on the plate");
    await late.until(`document.querySelector("#record li")?.textContent.startsWith("refused: the microphone had moved on (fence ")`, "the refusal at the top of the record");
    const top = await late.js(`document.querySelector("#record li").textContent`);
    expectThat(/^refused: the microphone had moved on \(fence \d+ is stale\)$/.test(top), `record: ${top}`);
    expectThat(await late.js(`document.querySelector("#record li").className === "refused"`), "the record line is not marked refused");
    const s = await stateOf();
    expectThat(s.belt.score === champion.score && s.belt.name === "Carl" && s.belt.version === 2, `the belt moved: ${JSON.stringify(s.belt)}`);
  });

  /** 18.25. It runs right after the how-to step, before anyone has shouted: a first shout hides the steps for good (localStorage). */
  async function calmStep() {
    const calm = await open(url(`gus-${run}`));
    await calm.ready();
    await calm.sideways(390, 844);
    const m = await calm.js(`(()=>{
      const lum=(c)=>{const [r,g,b]=c.match(/[\\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*r+.7152*g+.0722*b};
      const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
      const plate=getComputedStyle(document.getElementById("stage")).backgroundColor;
      const li=[...document.querySelectorAll("#howtoSteps li")];
      const visible=(e)=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.top>=0&&b.bottom<=window.innerHeight};
      const bright=[...document.querySelectorAll("button")].filter(b=>b.offsetParent!==null&&getComputedStyle(b).boxShadow!=="none").map(b=>b.id);
      const stage=document.getElementById("stage");
      const outside=document.getAnimations().filter(a=>a.playState==="running"&&!(a.effect&&a.effect.target&&stage.contains(a.effect.target))).length;
      return {bright, steps:li.length, stepsVisible:li.every(visible), example:document.getElementById("howtoExample").textContent, exampleVisible:visible(document.getElementById("howtoExample")),
        small:li.some(e=>parseFloat(getComputedStyle(e).fontSize)<13), contrast:Math.min(...li.map(e=>ratio(getComputedStyle(e).color,plate)), ratio(getComputedStyle(document.getElementById("howtoExample")).color,plate)),
        captionHidden:document.getElementById("caption").hidden, noteHidden:document.getElementById("plateNote").hidden, outside}})()`);
    expectThat(m.bright.length === 1 && m.bright[0] === "micButton", `bright controls: ${JSON.stringify(m.bright)}`);
    expectThat(m.steps === 3 && m.stepsVisible, `the three steps are not all on the first screen: ${JSON.stringify(m)}`);
    expectThat(/^“.+”$/.test(m.example) && m.exampleVisible, `the example is not readable: ${m.example}`);
    expectThat(!m.small, "a step is smaller than 13 px");
    expectThat(m.contrast >= 4.5, `the steps' contrast is ${m.contrast}`);
    expectThat(m.captionHidden && m.noteHidden, "something else already speaks on the plate");
    expectThat(m.outside === 0, `${m.outside} animations run outside the plate`);
  }

  await step("no sideways scroll, and the button is on the first screen, at 390x844 and at 1280x720", async () => {
    const fresh = await open(url(`eve-${run}`));
    await fresh.ready();
    for (const [w, h] of [[390, 844], [1280, 720]]) {
      for (const [label, p, withResult] of [["idle", fresh, false], ["result", first, true]]) {
        const m = await p.sideways(w, h);
        const at = `${label} at ${w}x${h}: ${JSON.stringify(m)}`;
        expectThat(m.scroll <= m.client, `scrolls sideways, ${at}`);
        expectThat(m.wide.length === 0, `has overflowing elements ${JSON.stringify(m.wide)}, ${at}`);
        // Everything of the first screen is inside the window, with no scrolling.
        // the contestant's card (number, name, death line) and the smug line fit on the first screen too (requirements 19.24)
        const must = [["beltLine", m.beltLine], ["poseName", m.poseName], ["card", m.card], ["smug", m.smug], ["skeleton", m.skeleton], ["status", m.status], ["name", m.name], ["button", m.button]];
        if (withResult) must.push(["total", m.total], ["parts", m.parts], ["judge line", m.judge]);
        for (const [what, box] of must) {
          expectThat(box !== null, `${what} is not shown, ${at}`);
          expectThat(box.top >= 0 && box.bottom <= m.height, `${what} is not inside the window (0..${m.height}), ${at}`);
        }
        expectThat(m.skeleton.height >= 150, `the skeleton is too small (${m.skeleton.height}), ${at}`);
        expectThat(m.name.bottom <= m.button.top + 2, `the name field is not just above the button, ${at}`);
        expectThat(m.button.top - m.name.bottom < 60, `the name field is far from the button, ${at}`);
        if (w >= 900) expectThat(m.controls.left >= m.stage.right - 1, `the controls are not beside the stage, ${at}`);
        else expectThat(m.button.top >= m.skeleton.bottom - 1, `the button is not under the skeleton, ${at}`);
        if (!withResult) expectThat((await p.js(`document.getElementById("result").hidden`)) === true, `the idle page shows a result`);
      }
    }
  });

  await step("a shout that names the contestant's number scores fit of at least 6 (the house judge, on the Node host)", async () => {
    // its own arena, so the belt checks above stay as they are
    const other = `${arena}-n`;
    const read = async () => (await fetch(`${base}/api/state?arena=${other}&me=e2e-viewer`)).json();
    let s = await read();
    // the contestant changes every 64 s: do not start in the last 15 s of a set
    if (64000 - (s.now % 64000) < 15000) {
      await sleep(64000 - (s.now % 64000) + 500);
      s = await read();
    }
    const shout = `Number ${s.contestant.number}, your ribs are a harp!`;
    const page = await open(`${base}/?arena=${other}&me=nia-${run}&name=Nia&say=${enc(shout)}&loud=60`);
    await page.ready();
    await page.press();
    const r = await page.result();
    if (/The house judge scored it/.test(r.judge)) expectThat(r.fit >= 6, `fit for naming the number is ${r.fit}: ${JSON.stringify(r)}`);
    else console.log(`      (judged by the AI judge: fit ${r.fit}; the house-judge check was skipped)`);
  });

  await step("a shout that is not a call keeps its score, cannot take the belt, and is told only to the shouter as 'not entered: not a call'", async () => {
    const other = `${arena}-z`;
    const page = await open(`${base}/?arena=${other}&me=zoe-${run}&name=Zoe&say=${enc("No the email please")}&loud=100`);
    await page.ready();
    await page.press();
    const r = await page.result();
    expectThat(r.total > 0, `the score is still shown: ${JSON.stringify(r)}`);
    expectThat(/The belt stays at 0\./.test(r.belt), `result: ${r.belt}`);
    const status = await page.text("status");
    expectThat(/not a call/.test(status) && /belt stays/.test(status), `status: ${status}`);
    await page.until(`[...document.querySelectorAll("#record li")].some(e=>e.textContent==="not entered: not a call")`, "my own line in the record");
    const s = await (await fetch(`${base}/api/state?arena=${other}&me=e2e-viewer`)).json();
    expectThat(s.belt.version === 0 && s.belt.name === "The house skeleton", `the belt moved: ${JSON.stringify(s.belt)}`);
    expectThat(s.hall.length === 0, "the hall has an entry");
    expectThat(!s.record.some((l) => /^attempt:/.test(l.text) || /not entered/.test(l.text)), `the public record shows it: ${JSON.stringify(s.record.map((l) => l.text))}`);
    expectThat(s.notEntered.length === 0 && !JSON.stringify(s).includes("the email"), "another visitor can see it");
  });

  await step("different arenas show different kinds: at least two kinds are seen, each with its card, its look and no console error (requirements 21.17)", async () => {
    // each arena has its own contestant, and about half the sets are the skeleton, so a handful of arenas show at least two kinds
    const seen = new Set();
    for (let i = 0; i < 12 && seen.size < 2; i++) {
      const page = await open(`${base}/?arena=${arena}-k${i}&me=kay-${run}-${i}`);
      await page.ready();
      await page.until(`document.querySelector("#skeleton svg")?.getAttribute("aria-label")?.includes("strikes the pose")`, "the figure");
      const label = await page.js(`document.querySelector("#skeleton svg").getAttribute("aria-label")`);
      const kind = kindOfLabel(label);
      expectThat(kind !== null, `no kind in the text alternative: ${label}`);
      expectThat((await page.js(`document.getElementById("skeleton").getAttribute("data-kind")`)) === kind, "data-kind and the text alternative disagree");
      expectThat(await page.js(`document.querySelectorAll("#skeleton svg [data-g='head'] ellipse").length > 0 && document.querySelectorAll("#skeleton svg .glow").length === 22`), `the ${kind} has no skull or no rib keys`);
      expectThat(await page.js(`document.querySelector('#skeleton svg [data-q="card"]') !== null`), `the ${kind} has no number card`);
      if (kind !== "skeleton") expectThat(await page.js(`document.querySelector('#skeleton svg [data-q="kind"]') !== null`), `the ${kind}'s look is not drawn`);
      seen.add(kind);
    }
    expectThat(seen.size >= 2, `only one kind seen in 12 arenas: ${[...seen].join(", ")}`);
    console.log(`      (kinds seen: ${[...seen].join(", ")})`);
  });

  await step("no console errors on any page", async () => {
    // The late shout is refused with 409 on purpose (a step above checks it), and the browser logs that response: not an error of the page.
    const all = pages.flatMap((p) => p.errors).filter((e) => !(e.includes("status of 409") && e.includes("/api/shout")));
    expectThat(all.length === 0, `errors: ${all.join(" | ")}`);
  });
} catch {
  /* the failing step is already printed */
} finally {
  for (const p of pages) void p;
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}

const failed = results.filter((r) => !r[0]).length;
console.log(`\n${results.length - failed}/${results.length} steps passed${failed ? ` (${failed} failed)` : ""}. Arena: ${arena}`);
process.exit(failed === 0 && results.length > 0 ? 0 : 1);
