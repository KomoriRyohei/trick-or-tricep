import { matchScore, strength, type Part } from "../face/match.ts";
import { channels, decodePose, encodePose, medianPose, toPose, type RawFace } from "../face/pose.ts";
import { RESTING, SLIDER_KEYS, sliderPose, sliderView, type Sliders } from "../face/sliders.ts";
import { averageFace, startCamera, type Camera } from "./camera.ts";
import { copies, pickLang, type Copy } from "../copy/index.ts";
import { whoText } from "../copy/who.ts";
import { HOLD_START, holdStep, type HoldState } from "./hold.ts";
import { inkFor, toneColor, type Ink } from "./ink.ts";
import { createMask } from "./mask.ts";
import { pollDue, type PollState } from "./poll.ts";
import { createSound } from "./sound.ts";

type Src = "cam" | "slider";
interface Notice { kind: "turned" | "stolen"; who: string | null; score: number; turnedAway: number }
interface State {
  token: string; demo: boolean; rev: number; isHolder: boolean; ownerName: string | null; reign: number; holders: number;
  phase: "open" | "arranging"; face: { t: string; src: Src } | null; provisional: boolean; arrangeInMs: number | null;
  turnedAway: number; triesLeft: number; threshold: number; sliderThreshold: number; minStrength: number;
  notices: Notice[]; reigns: { reign: number; who: string | null; turnedAway: number; to: number | null; stealScore: number | null }[];
}
interface AttemptReply {
  ok: boolean; reason?: "holder" | "no-face" | "no-tries" | "cannot" | "taken" | "busy";
  result?: { score: number; passed: boolean; limit: number; triesLeft: number; worst: Part | null; best: Part | null };
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const el = (tag: string, text: string, cls = "") => Object.assign(document.createElement(tag), { textContent: text, className: cls });

/** The countdown before a hand-made capture, the beeps of the automatic lend, and how long that capture lasts. */
const COUNT_MS = 700;
const AUTO_COUNT_MS = 900;
const CAPTURE_MS = 1500;
/** How many of the best frames of the held second are sent (their median). */
const BEST_FRAMES = 5;
/** Stands in for the pose of a moment with no face. It scores nothing, so it is never part of a held run. */
const NO_POSE = new Uint8Array(0);

// Who am I: a random id kept in this browser. `?me=b` lets one Mac play two people in two windows.
const params = new URLSearchParams(location.search);
const me = params.get("me") ?? (localStorage.noppera ??= crypto.randomUUID());

// Language: `?lang=en|ja`, else the browser's. Names arrive as codes and become words here.
const lang = pickLang(location.search, navigator.language);
const t: Copy = copies[lang];
const who = (code: string | null) => whoText(t.names, code);
document.documentElement.lang = lang;
document.title = t.page.title;
for (const node of document.querySelectorAll<HTMLElement>("[data-i18n]")) node.textContent = t.page[node.dataset.i18n as keyof Copy["page"]];
for (const node of document.querySelectorAll<HTMLElement>("[data-i18n-aria]")) node.setAttribute("aria-label", t.page[node.dataset.i18nAria as keyof Copy["page"]]);
// The tuning panel (the numbers, the "not copying" mark) is for whoever sets the threshold: `?debug` only.
$("tuning").hidden = !params.has("debug");

// Sound: Web Audio only, played and never recorded. The first tap on the page unlocks it (iOS plays nothing before one).
const sound = createSound((() => { try { return localStorage; } catch { return undefined; } })());
function paintSound() {
  const button = $<HTMLButtonElement>("sound");
  button.disabled = !sound.available;
  button.textContent = !sound.available ? t.sound.none : sound.enabled() ? t.sound.on : t.sound.off;
  button.setAttribute("aria-pressed", String(sound.available && sound.enabled()));
}
$("sound").onclick = () => {
  sound.setEnabled(!sound.enabled());
  paintSound();
};
paintSound();
for (const event of ["pointerdown", "touchend", "click", "keydown"]) window.addEventListener(event, () => sound.unlock(), { capture: true, passive: true });

const drawGhost = createMask($("ghost") as unknown as SVGSVGElement);
const drawMe = createMask($("me") as unknown as SVGSVGElement);
drawMe(null);

let token = "noppera";
let state: State;
let target: Uint8Array | null = null;
let camera: Camera | null = null;
let rest: RawFace | null = null;
let recent: Uint8Array[] = [];
let mode: "look" | "play" | "holder" = "look";
/** Once the camera has failed or been turned down, faces are made by hand. */
let byHand = params.has("nocam");
let hand: Sliders = { ...RESTING };
let busy = false;
let run = 0;
const poll: PollState = { lastRefreshAt: 0, lastInteractionAt: Date.now(), visible: !document.hidden };

// One try, one send. `tryOpen` is true from the moment a try (or a lend) starts until the first of the button, the one-second hold
// and the automatic capture claims it. The others then find it closed and do nothing.
let tryOpen = false;
const claim = (): boolean => {
  if (!tryOpen) return false;
  tryOpen = false;
  return true;
};
let hold: HoldState = HOLD_START;
let frames: { at: number; score: number; pose: Uint8Array }[] = [];
let sliderTimer = 0;
/** Receives every pose of the camera while set (the automatic lend collects its 1.5 seconds here). */
let tap: ((pose: Uint8Array) => void) | null = null;
/** Bumped to cancel an automatic lend that is counting down. */
let autoToken = 0;
let lastOver: boolean | null = null;

const say = (message: string, sub = "", tone: "" | "red" | "ok" = "") => {
  $("msg").textContent = message;
  $("msg").className = "msg " + tone;
  $("sub").textContent = sub;
  // The line for first-timers sits under the main instruction, and only while that instruction is on the screen.
  $("how").hidden = message !== t.look.inviteMsg;
};

function buttons(...list: ([label: string, action: () => void, main?: boolean] | null)[]) {
  const box = $("controls");
  box.innerHTML = "";
  for (const item of list) {
    if (!item) continue;
    const b = el("button", item[0], item[2] ? "main" : "") as HTMLButtonElement;
    b.disabled = busy;
    b.onclick = item[1];
    box.append(b);
  }
}

/**
 * The score as a figure, a rule, a line of text for screen readers (only when it crosses the line), and the weight of the ink.
 * `max` is what the full rule means; the ink is worked out on a 0 to 100 scale. Returns the ink for the mask.
 */
function gauge(value: number, limit: number, max: number, note: string, words: readonly [over: string, under: string]): Ink {
  const percent = (value / max) * 100;
  const ink = inkFor(percent, (limit / max) * 100);
  const over = value >= limit;
  $("gauge").hidden = false;
  $("score").textContent = String(Math.round(value));
  $("scoreNote").textContent = note;
  $("scoreBox").style.setProperty("--w", String(ink.width));
  const bar = $("bar");
  bar.style.width = `${Math.min(100, percent)}%`;
  bar.style.height = `${Math.max(1, ink.width * 0.8)}px`;
  bar.style.background = toneColor(ink.tone);
  $("line").style.left = `${(limit / max) * 100}%`;
  if (over !== lastOver) {
    lastOver = over;
    $("state").textContent = over ? words[0] : words[1];
  }
  return ink;
}

async function call<T>(path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, data: (await res.json()) as T };
}

async function refresh() {
  poll.lastRefreshAt = Date.now();
  state = (await call<State>(`/api/state?me=${encodeURIComponent(me)}&token=${encodeURIComponent(token)}`)).data;
  target = decodePose(state.face?.t);
  const holderName = state.isHolder ? t.you : who(state.ownerName);
  $("world").replaceChildren(t.world.before(state.reign), el("b", holderName), t.world.middle, el("b", t.world.people(state.turnedAway)));
  drawGhost(target ? channels(target) : null);
  const byHandFace = state.face?.src === "slider";
  $("ghostCap").textContent = !target ? t.ghostCap.none : state.isHolder ? t.ghostCap.mine(byHandFace) : state.provisional ? t.ghostCap.provisional : t.ghostCap.theirs(holderName, byHandFace);
  $("banner").hidden = !state.demo;

  $("notices").replaceChildren(...state.notices.map((n) =>
    n.kind === "turned"
      ? el("li", t.notice.turned(who(n.who), n.score, n.turnedAway))
      : el("li", t.notice.stolen(who(n.who), n.score, n.turnedAway), "hot")));
  $("noNotices").hidden = state.notices.length > 0;
  $("reigns").replaceChildren(...state.reigns.map((r) => {
    const row = document.createElement("tr");
    row.append(el("td", `${r.reign}`, "num"), el("td", who(r.who)), el("td", t.world.people(r.turnedAway), "num"), el("td", r.to === null ? t.currentHolder : `${r.stealScore}`, "num"));
    return row;
  }));
}

function stopInput() {
  run++;
  autoToken++;
  tryOpen = false;
  tap = null;
  busy = false;
  clearInterval(sliderTimer);
  sound.stopTone();
  camera?.stop();
  camera = null;
  recent = [];
  frames = [];
  hold = HOLD_START;
  $("meBox").hidden = true;
  $("sliders").hidden = true;
  drawMe(null);
}

/** A new try (or lend) begins: the hold starts from nothing, and the first sender may claim it. */
function startTry() {
  hold = HOLD_START;
  frames = [];
  lastOver = null;
  tryOpen = true;
}

/** Turn the camera on and take the resting face. On any failure, say why in a few words and switch to making faces by hand. */
async function openCamera(): Promise<boolean> {
  busy = true;
  buttons();
  say(t.camera.preparing, t.camera.preparingSub);
  const giveUp = (why: string) => {
    stopInput();
    busy = false;
    byHand = true;
    say(why, t.camera.toSliders);
    return false;
  };
  try {
    camera = await startCamera($<HTMLVideoElement>("cam"));
  } catch (error) {
    return giveUp((error as Error)?.name === "NotAllowedError" ? t.camera.denied : t.camera.unavailable);
  }
  for (let i = 0; i < 60 && !camera.read(); i++) await wait(66);
  // For checking the flow with a still picture as the camera: `?rest=zero` measures from an empty face instead of the person's own.
  if (params.get("rest") === "zero") rest = { shapes: {}, yaw: 0, pitch: 0, roll: 0 };
  if (!rest) {
    say(t.camera.relax, t.camera.relaxSub);
    await wait(700);
    const measured: RawFace[] = [];
    for (let i = 0; i < 15; i++) {
      const face = camera?.read();
      if (face) measured.push(face);
      await wait(66);
    }
    if (measured.length < 6) return giveUp(t.camera.noFace);
    rest = averageFace(measured);
  } else if (!camera.read()) return giveUp(t.camera.noFace);
  busy = false;
  $("meBox").hidden = false;
  return true;
}

/**
 * While the camera is on: draw my own mask and keep the last few poses. `onPose` may return the ink to draw it with.
 * A moment with no face is given to `onLost`, so a hold in progress starts over.
 */
function live(onPose: (pose: Uint8Array) => Ink, onLost?: () => void) {
  const mine = ++run;
  const tick = () => {
    if (mine !== run || !camera) return;
    const face = camera.read();
    if (face && rest) {
      const pose = toPose(face, rest);
      recent.push(pose);
      if (recent.length > 8) recent.shift();
      tap?.(pose);
      drawMe(channels(pose), onPose(pose));
      debug(pose);
    } else onLost?.();
    requestAnimationFrame(tick);
  };
  tick();
}

/** Seven sliders in place of the camera. */
function sliders(onPose: (pose: Uint8Array) => Ink) {
  run++;
  const box = $("sliders");
  box.hidden = false;
  $("meBox").hidden = false;
  const update = () => {
    const pose = sliderPose(hand);
    drawMe(channels(pose), onPose(pose));
    debug(pose);
  };
  box.replaceChildren(...SLIDER_KEYS.map((key) => {
    const input = Object.assign(document.createElement("input"), { type: "range", min: key === "jaw" ? "0" : "-1", max: "1", step: "0.05", value: String(hand[key]) });
    input.oninput = () => {
      hand = { ...hand, [key]: Number(input.value) };
      update();
    };
    const label = document.createElement("label");
    label.append(el("span", t.sliders[key]), input);
    return label;
  }));
  update();
}

/**
 * 3, 2, 1, with a beep each, then the median of the last frames. Returns undefined when the input was stopped meanwhile
 * (the hold or something else took over), and null when there were too few frames.
 */
async function countdown(text: string): Promise<Uint8Array | null | undefined> {
  if (!tryOpen) return undefined; // the try was already sent by the hold: nothing to count down to
  const mine = run;
  busy = true;
  buttons();
  for (const n of [3, 2, 1]) {
    say(String(n), text);
    sound.beep(n);
    await wait(COUNT_MS);
    if (mine !== run) return undefined;
  }
  busy = false;
  return recent.length >= 3 ? medianPose(recent) : null;
}

function debug(pose: Uint8Array) {
  const top = (p: Uint8Array) => Object.entries(channels(p)).filter(([, v]) => v > 0.15).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(2)}`).join("  ");
  $("debug").textContent = `me ${me}  token ${token}  tracker ${camera?.delegate ?? "-"}\n${t.debug.target}  ${target ? top(target) : "-"}\n${t.debug.you} ${top(pose)}\n${t.debug.strength} ${strength(pose).toFixed(2)}`;
}

/**
 * Every new score of a try: the tone follows it, and the hold decides whether the try goes out by itself.
 * The pose that is sent is the median of the best frames of the held second.
 */
function track(score: number, limit: number, pose: Uint8Array, src: Src) {
  sound.tone(score, limit);
  const at = performance.now();
  frames.push({ at, score, pose });
  while (frames.length > 0 && at - frames[0]!.at > 2000) frames.shift();
  const step = holdStep(hold, at, score, limit);
  hold = step.state;
  if (!step.fire) return;
  const since = step.state.since ?? at;
  const best = frames.filter((f) => f.at >= since).sort((a, b) => b.score - a.score).slice(0, BEST_FRAMES);
  if (best.length === 0 || !claim()) return;
  say(t.auto.held, "", "ok");
  void judge(medianPose(best.map((f) => f.pose)), src);
}

/* ---------- the screens ---------- */

async function look(): Promise<void> {
  stopInput();
  mode = "look";
  $("gauge").hidden = true;
  await refresh();
  if (state.isHolder && state.phase === "open") return holder();
  if (state.isHolder) {
    // The camera opens only on a tap, never by itself.
    say(t.look.mineMsg, t.look.mineSub, "ok");
    return buttons([t.button.chooseFace, lend, true]);
  }
  if (!target) {
    const minutes = Math.max(1, Math.ceil((state.arrangeInMs ?? 0) / 60_000));
    say(t.look.arrangingMsg, t.look.arrangingSub(minutes));
    return buttons([t.button.lookAgain, look]);
  }
  if (state.triesLeft <= 0) {
    say(t.look.noTriesMsg, t.look.noTriesSub, "red");
    return buttons([t.button.lookAgain, look]);
  }
  say(t.look.inviteMsg, t.look.inviteSub(state.threshold, state.sliderThreshold, state.triesLeft));
  buttons(byHand ? [t.button.imitateHand, imitate, true] : [t.button.imitateCam, imitate, true], byHand ? [t.button.useCamera, () => { byHand = false; void imitate(); }] : [t.button.noCamera, () => { byHand = true; void imitate(); }], [t.button.lookAgain, look]);
}

async function imitate(): Promise<void> {
  if (!target) return look();
  stopInput();
  mode = "play";
  const goal = target;
  if (!byHand && !(await openCamera())) await wait(1400);
  if (byHand) {
    const view = sliderView(goal);
    const limit = state.sliderThreshold;
    say(t.imitate.handMsg, t.imitate.handSub(limit, state.triesLeft));
    startTry();
    let current = { score: 0, pose: sliderPose(hand) };
    sliders((pose) => {
      current = { score: matchScore(view, pose), pose };
      return gauge(current.score, limit, 100, t.imitate.gaugeNote(limit), [t.auto.over(limit), t.auto.under(limit)]);
    });
    // A slider changes only when it is moved, so the hold and the tone are fed from a timer.
    sliderTimer = window.setInterval(() => {
      if (!document.hidden) track(current.score, limit, current.pose, "slider");
    }, 100);
    return buttons(
      [t.button.go, () => { if (claim()) void judge(sliderPose(hand), "slider"); }, true],
      [t.button.useCamera, () => { byHand = false; void imitate(); }],
      [t.button.quit, look],
    );
  }
  const limit = state.threshold;
  say(t.imitate.camMsg, t.imitate.camSub(state.triesLeft));
  startTry();
  live((pose) => {
    const score = matchScore(goal, pose);
    const ink = gauge(score, limit, 100, t.imitate.gaugeNote(limit), [t.auto.over(limit), t.auto.under(limit)]);
    track(score, limit, pose, "cam");
    return ink;
  }, () => track(0, limit, NO_POSE, "cam")); // no face in view: a score of nothing, so the second starts over
  buttons(
    [t.button.go, async () => {
      const pose = await countdown(t.camera.hold);
      if (pose === undefined || !claim()) return;
      void judge(pose, "cam");
    }, true],
    [t.button.noCamera, () => { byHand = true; void imitate(); }],
    [t.button.remeasure, () => { rest = null; void imitate(); }],
    [t.button.quit, look],
  );
}

async function judge(pose: Uint8Array | null, src: Src): Promise<void> {
  stopInput();
  if (!pose) {
    say(t.judge.noFaceMsg, t.judge.noFaceSub, "red");
    sound.missed();
    return buttons([t.button.again, imitate, true], [t.button.noCamera, () => { byHand = true; void imitate(); }]);
  }
  // While the answer is on its way, no button is live: a second press cannot make a second attempt.
  busy = true;
  buttons();
  let data: AttemptReply;
  try {
    data = (await call<AttemptReply>("/api/attempt", { me, token, src, pose: encodePose(pose), key: crypto.randomUUID(), mimic: !$<HTMLInputElement>("notMimic").checked })).data;
    await refresh();
  } catch {
    busy = false;
    say(t.judge.busyMsg, t.judge.busySub, "red");
    return buttons([t.button.seeCurrent, look, true]);
  }
  busy = false;
  const result = data.result;
  if (!data.ok || !result) {
    const taker = t.judge.takenMsg(who(state.ownerName));
    const why: Record<string, [string, string]> = {
      "no-face": [taker, t.judge.takenSub],
      taken: [taker, t.judge.takenSub],
      "no-tries": [t.judge.noTriesMsg, t.judge.noTriesSub],
      cannot: [t.judge.cannotMsg, t.judge.cannotSub],
      holder: [t.judge.holderMsg, t.judge.holderSub],
      busy: [t.judge.busyMsg, t.judge.busySub],
    };
    say(...(why[data.reason ?? "busy"] ?? why.busy!), "red");
    sound.missed();
    return buttons([t.button.seeCurrent, look, true]);
  }
  lastOver = null;
  gauge(result.score, result.limit, 100, t.imitate.gaugeNote(result.limit), [t.auto.over(result.limit), t.auto.under(result.limit)]);
  if (result.passed) {
    $("flash").classList.remove("on");
    void $("flash").offsetWidth;
    $("flash").classList.add("on");
    try { navigator.vibrate?.([60, 40, 160]); } catch { /* not every device vibrates */ }
    sound.taken();
    say(t.judge.wonMsg, t.judge.wonSub, "ok");
    return buttons([t.button.chooseFace, lend, true]);
  }
  sound.missed();
  const hint = result.worst ? t.judge.hint(result.best ? t.parts[result.best] : null, t.parts[result.worst]) : "";
  if (result.triesLeft <= 0) {
    say(t.judge.turnedMsg, t.judge.turnedSub(hint), "red");
    return buttons([t.button.lookAgain, look, true]);
  }
  say(t.judge.missedMsg, t.judge.missedSub(hint, result.triesLeft), "red");
  buttons([t.button.imitateAgain, imitate, true], [t.button.quit, look]);
}

async function lend(): Promise<void> {
  stopInput();
  mode = "play";
  await refresh();
  if (!state.isHolder) return look();
  if (!byHand && !(await openCamera())) await wait(1400);
  drawGhost(null);
  const note = t.lend.gaugeNote;
  const max = state.minStrength * 4;
  const words = [t.auto.strong, t.auto.faint] as const;
  startTry();
  if (byHand) {
    say(t.lend.handMsg, t.lend.handSub);
    sliders((pose) => gauge(strength(pose), state.minStrength, max, note, words));
    return buttons([t.button.sendOff, () => { if (claim()) void wear(sliderPose(hand), "slider"); }, true], [t.button.makeWithCamera, () => { byHand = false; void lend(); }]);
  }
  say(t.lend.camMsg, t.auto.lendSub);
  live((pose) => gauge(strength(pose), state.minStrength, max, note, words));
  buttons(
    [t.button.sendOff, async () => {
      autoToken++;
      const pose = await countdown(t.camera.holdFace);
      if (pose === undefined || !claim()) return;
      void wear(pose, "cam");
    }, true],
    [t.button.noCamera, () => { byHand = true; void lend(); }],
  );
  void autoLend();
}

/**
 * Lending by the camera without looking: three beeps (and the numbers on screen), then the face is captured over 1.5 seconds.
 * A face that is too weak is said so, and the count starts again. A press of any button, or leaving the page, stops it.
 */
async function autoLend(): Promise<void> {
  const mine = ++autoToken;
  const frame = run;
  const alive = () => mine === autoToken && frame === run && camera !== null;
  while (alive()) {
    for (const n of [3, 2, 1]) {
      say(String(n), t.auto.lendSub);
      sound.beep(n);
      await wait(AUTO_COUNT_MS);
      if (!alive()) return;
    }
    say(t.camera.holdFace, t.auto.lendSub);
    const got: Uint8Array[] = [];
    tap = (pose) => got.push(pose);
    await wait(CAPTURE_MS);
    tap = null;
    if (!alive()) return;
    const pose = got.length >= 3 ? medianPose(got) : null;
    if (pose && strength(pose) >= state.minStrength) {
      if (claim()) await wear(pose, "cam");
      return;
    }
    say(t.lend.plainMsg, t.auto.again, "red");
    sound.missed();
    await wait(1400);
  }
}

async function wear(pose: Uint8Array | null, src: Src): Promise<void> {
  if (!pose || strength(pose) < state.minStrength) {
    say(t.lend.plainMsg, t.lend.plainSub, "red");
    sound.missed();
    return buttons([t.button.retry, lend, true]);
  }
  stopInput();
  busy = true;
  buttons();
  let status: number;
  try {
    status = (await call("/api/wear", { me, token, src, pose: encodePose(pose), key: crypto.randomUUID() })).status;
  } catch {
    status = 0;
  }
  busy = false;
  if (status !== 200) {
    say(status === 422 ? t.lend.plainMsg : t.lend.failedMsg, t.lend.failedSub, "red");
    sound.missed();
    return buttons([t.button.retry, lend, true]);
  }
  await holder();
}

const holderText = () => say(t.holder.msg, t.holder.sub(state.turnedAway));

async function holder(): Promise<void> {
  stopInput();
  mode = "holder";
  $("gauge").hidden = true;
  await refresh();
  holderText();
  buttons(state.demo ? null : [t.button.fastForward, startDemo, true], [t.button.redoFace, lend]);
}

/** A separate demo ghost that wears my face, on a fast clock: sample visitors come, fail, and at last one takes it. */
async function startDemo(): Promise<void> {
  const { status, data } = await call<{ token?: string }>("/api/demo/start", { me });
  if (status !== 200 || !data.token) return;
  token = data.token;
  await holder();
}

$("backReal").onclick = () => {
  token = "noppera";
  void look();
};

// Keep the holder's and the waiting visitor's view fresh, slowly: at most every 15 seconds, only while the tab is visible,
// and not at all after 10 minutes without a touch (any touch starts it again). Nothing is polled while a face is being made.
for (const event of ["pointerdown", "keydown", "touchstart", "input"]) {
  window.addEventListener(event, () => { poll.lastInteractionAt = Date.now(); }, { passive: true });
}
let polling = false;
setInterval(async () => {
  poll.visible = !document.hidden;
  if (polling || busy || mode === "play" || !pollDue(poll, Date.now())) return;
  polling = true;
  try {
    await pollOnce();
  } finally {
    polling = false;
  }
}, 1000);

async function pollOnce(): Promise<void> {
  if (mode === "holder") {
    await refresh();
    if (state.isHolder) return holderText();
    mode = "look";
    const stolen = state.notices.find((n) => n.kind === "stolen");
    say(t.holder.lostMsg, stolen ? t.holder.lostSub(who(stolen.who), stolen.score, stolen.turnedAway) : t.holder.lostSubPlain, "red");
    sound.missed();
    buttons([t.button.takeBack, look, true]);
  } else if (mode === "look" && $("controls").textContent?.includes(t.button.lookAgain)) {
    const before = JSON.stringify([state?.face, state?.triesLeft, state?.isHolder]);
    await refresh();
    if (JSON.stringify([state.face, state.triesLeft, state.isHolder]) !== before) void look();
  }
}

// Leaving or hiding the page stops the camera at once.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && camera) void look();
});
window.addEventListener("pagehide", stopInput);

void look();
