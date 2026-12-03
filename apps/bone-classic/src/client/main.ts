import { en } from "../copy/en.ts";
import { challengeLink, challengeVerdict, readChallenge } from "../shared/challenge.ts";
import { loudFrom } from "../shared/loudness.ts";
import { cleanName } from "../shared/names.ts";
import { readParams } from "../shared/params.ts";
import { isLive, nextPollIn } from "../shared/poll.ts";
import { poseAt } from "../shared/poses.ts";
import { createApi, type ShoutResult, type StateView } from "./api.ts";
import { buildSkeleton, renderSkeleton } from "./skeleton.ts";
import { hasRecognition, listen, openRoom, prepareSupport, type Listening, type Room, type Support } from "./voice.ts";

const HOLD_MS = 5000;
const AMBIENT_MS = 1000;
/** The page stops listening this long before the hold ends, so the last words and the request arrive in time. */
const STOP_BEFORE_MS = 900;
const PREFACE_MS = 5000;

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- who I am ----------------------------------------------------------------------------------------------------------
const params = readParams(location.search);
const newId = (): string => crypto.randomUUID().replace(/-/g, "").slice(0, 24);
function stored(key: string, make: () => string): string {
  try {
    return localStorage.getItem(key) ?? (localStorage.setItem(key, make()), localStorage.getItem(key) ?? make());
  } catch {
    return make();
  }
}
// `?me=` lets one machine be two participants (the end-to-end script uses it).
const me = params.me ?? stored("bone.me", newId);
/** A seat is the participant of one press cycle: a new one after every hold, so the last speaker can speak again. */
let seat = newId();
const api = createApi(params.arena);
const challenge = readChallenge(params.beat, params.by);

// ---- state -------------------------------------------------------------------------------------------------------------
type Phase = "idle" | "measuring" | "taking" | "holding" | "sending" | "typed";
let phase: Phase = "idle";
let view: StateView | null = null;
let viewAt = 0;
let offset = 0;
let lastRefreshAt = 0;
let lastInteractionAt = Date.now();
let lastActionAt = 0;
let visible = !document.hidden;
let refreshing = false;
let support: Support | null = null;
let shownPose = "";
let shownPride = -1;
let finishNow: (() => void) | null = null;
/** After a shout, its outcome (a refusal, a result) stays in the status line until the visitor presses again. */
let keepStatus = false;

const nameBox = $("name") as HTMLInputElement;
try {
  nameBox.value = localStorage.getItem("bone.name") ?? "";
} catch {
  /* no storage: the name is just not remembered */
}
// `?name=` prefills the field (already checked like the field itself); a bad one leaves the field as it was.
if (params.name !== null) nameBox.value = params.name;

/** The score on the screen or not. While it is shown, the live lines and the audience step aside (see the CSS), so it all fits one screen. */
function setResult(visible: boolean): void {
  $("result").hidden = !visible;
  document.querySelector("main")!.classList.toggle("has-result", visible);
}
nameBox.addEventListener("change", () => {
  try {
    localStorage.setItem("bone.name", nameBox.value);
  } catch {
    /* ignore */
  }
});
const myName = (): string => cleanName(nameBox.value, me);

// ---- drawing -----------------------------------------------------------------------------------------------------------
const MINI = (up: boolean): string =>
  `<svg viewBox="0 0 20 24" aria-hidden="true" fill="none" stroke="var(--ink)" stroke-width="1.4" stroke-linecap="round"><circle cx="10" cy="6" r="4" fill="var(--paper)"/><circle cx="8.4" cy="5.6" r="1" fill="var(--ink)"/><circle cx="11.6" cy="5.6" r="1" fill="var(--ink)"/><line x1="10" y1="10" x2="10" y2="20"/><line x1="10" y1="13" x2="${up ? 4 : 5}" y2="${up ? 7 : 17}"/><line x1="10" y1="13" x2="${up ? 16 : 15}" y2="${up ? 7 : 17}"/></svg>`;

function drawSkeleton(): void {
  const now = Date.now() + offset;
  const pose = poseAt(now).pose;
  const pride = Math.min(1, Math.max(0, (view?.belt.score ?? 0) / 100));
  const rounded = Math.round(pride * 20) / 20;
  if (pose.id === shownPose && rounded === shownPride) return;
  shownPose = pose.id;
  shownPride = rounded;
  $("skeleton").innerHTML = renderSkeleton(buildSkeleton(pose.id, rounded), `The skeleton strikes the pose: ${pose.name}`);
  $("poseName").textContent = en.pose(pose.name);
}

function drawStand(): void {
  const a = view?.audience;
  const n = a?.shown ?? 0;
  const up = (a?.recent ?? 0) > 0;
  const box = $("stand");
  const note = $("standNote");
  box.querySelectorAll("svg").forEach((el) => el.remove());
  box.insertAdjacentHTML("afterbegin", Array.from({ length: n }, () => MINI(up)).join(""));
  note.textContent = a ? `${en.audience.here(a.here)}. ${en.audience.cheers(a.cheers)}.` : "";
}

function drawRecord(): void {
  const list = $("record");
  list.replaceChildren();
  const rows = view?.record ?? [];
  if (rows.length === 0) {
    const li = document.createElement("li");
    li.className = "mute";
    li.textContent = en.record.empty;
    list.append(li);
    return;
  }
  for (const row of rows) {
    const li = document.createElement("li");
    li.textContent = row.text;
    // Red only for what is refused or stale.
    if (/^refused|stale/.test(row.text)) li.className = "refused";
    list.append(li);
  }
}

function drawHall(): void {
  const list = $("hall");
  list.replaceChildren();
  const rows = view?.hall ?? [];
  if (rows.length === 0) {
    const li = document.createElement("li");
    li.className = "mute";
    li.textContent = en.hall.empty;
    list.append(li);
    return;
  }
  for (const row of rows) {
    const li = document.createElement("li");
    li.textContent = `${row.name}, ${row.score}. “${row.shout ?? ""}” ${en.day(row.at)}`;
    list.append(li);
  }
}

function drawBelt(): void {
  const b = view?.belt;
  $("beltLine").textContent = b ? `${en.beltLine(b.name, b.score, b.shout)}${b.mine ? " " + en.beltYou : ""}` : "Reading the belt…";
}

/** The microphone's time left, from the last answer and the time that has passed since. */
const micLeft = (): number => Math.max(0, (view?.mic.leftMs ?? 0) - (performance.now() - viewAt));

function drawStatus(): void {
  if (phase !== "idle" || !view || keepStatus) return;
  const m = view.mic;
  const lines: string[] = [];
  if (m.myTurn) lines.push(en.status.yourTurn);
  else if (m.state === "held") lines.push(en.status.held(m.holder ?? "Someone", Math.ceil(micLeft() / 1000)));
  else lines.push(en.status.free);
  if (m.position !== null && !m.myTurn) lines.push(en.status.inLine(m.position));
  else lines.push(m.waiting > 0 ? en.status.waiting(m.waiting) : en.status.nobodyWaiting);
  setStatus(lines.join(" "), false);
}

function setStatus(text: string, red: boolean): void {
  const el = $("status");
  el.textContent = text;
  el.className = red ? "red" : "";
}

function drawButton(): void {
  const b = $("micButton") as HTMLButtonElement;
  const m = view?.mic;
  const noVoice = params.say === null && !hasRecognition();
  let label: string = en.button.take;
  let disabled = false;
  if (phase === "measuring") (label = en.button.measuring), (disabled = true);
  else if (phase === "taking" || phase === "sending" || phase === "typed") (label = en.button.working), (disabled = true);
  else if (phase === "holding") label = en.button.done;
  else if (m?.myTurn) label = en.button.yourTurn;
  else if (m && m.position !== null) (label = en.button.waiting(m.position)), (disabled = true);
  else if (noVoice) (label = en.button.unavailable), (disabled = true);
  b.textContent = label;
  b.disabled = disabled;
}

function drawNotice(): void {
  const kind = support?.kind;
  $("notice").textContent = kind === "local" ? en.notice.local : kind === "cloud" ? en.notice.cloud : en.notice.unknown;
}

function drawChallenge(score?: number): void {
  const el = $("challenge");
  if (!challenge) return;
  el.hidden = false;
  let text = en.challenge(challenge.beat, challenge.by);
  if (score !== undefined) {
    const v = challengeVerdict(challenge.beat, score);
    text += " " + (v === "beaten" ? en.challengeBeaten(challenge.beat) : v === "tied" ? en.challengeTied(challenge.beat) : en.challengeShort(challenge.beat, score));
  }
  el.textContent = text;
}

function drawAll(): void {
  drawSkeleton();
  drawBelt();
  drawStand();
  drawRecord();
  drawHall();
  drawStatus();
  drawButton();
}

// ---- the server --------------------------------------------------------------------------------------------------------
async function refresh(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const v = await api.state(me, seat);
    view = v;
    viewAt = performance.now();
    offset = v.now - Date.now();
    lastRefreshAt = Date.now();
    drawAll();
  } catch {
    if (phase === "idle") setStatus(en.status.error, false);
  } finally {
    refreshing = false;
  }
}

function tick(): void {
  drawSkeleton();
  drawStatus();
  const now = Date.now();
  const live = view ? isLive({ micState: view.mic.state, position: view.mic.position }, lastActionAt, now) : true;
  const wait = nextPollIn({ lastRefreshAt, lastInteractionAt, visible, live }, now);
  if (wait === 0) void refresh();
}
setInterval(tick, 500);

function touched(): void {
  const wasStopped = nextPollIn({ lastRefreshAt, lastInteractionAt, visible, live: false }, Date.now()) === null;
  lastInteractionAt = Date.now();
  if (wasStopped && visible) void refresh();
}
for (const type of ["pointerdown", "keydown", "touchstart"]) document.addEventListener(type, touched, { passive: true });
document.addEventListener("visibilitychange", () => {
  visible = !document.hidden;
  if (visible) {
    lastInteractionAt = Date.now();
    void refresh();
  }
});

// ---- the result --------------------------------------------------------------------------------------------------------
function countUp(el: HTMLElement, to: number): void {
  if (reduced || to === 0) {
    el.textContent = String(to);
    return;
  }
  const start = performance.now();
  const step = (t: number): void => {
    const k = Math.min(1, (t - start) / 900);
    el.textContent = String(Math.round(to * k));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function showResult(r: ShoutResult): void {
  setResult(true);
  countUp($("total"), r.total);
  $("pBite").textContent = String(r.parts.bite);
  $("pForm").textContent = String(r.parts.form);
  $("pFit").textContent = String(r.parts.fit);
  $("pVolume").textContent = String(r.parts.volume);
  $("resultSummary").textContent = en.result.summary(r.total, r.parts.bite, r.parts.form, r.parts.fit, r.parts.volume);
  $("judgeLine").textContent = r.moderated ? en.result.notShown : `“${r.comment}” ${r.judge === "ai" ? en.result.judgeAi : en.result.judgeHouse}`;
  $("beltResult").textContent = r.took ? en.result.tookBelt(r.total) : en.result.keptBelt(r.beltScore);
  const link = $("challengeLink") as HTMLAnchorElement;
  if (r.shown && r.total > 0) {
    link.hidden = false;
    link.href = challengeLink(r.total, r.name, params.arena);
    link.textContent = en.result.beat(r.total);
  } else {
    link.hidden = true;
  }
  setStatus(r.empty ? en.status.nothingHeard : en.status.idle, false);
  if (challenge) drawChallenge(r.total);
}

// ---- pressing the button -----------------------------------------------------------------------------------------------
async function sendShout(fence: number, text: string, loud: number, typed: boolean): Promise<void> {
  phase = "sending";
  drawButton();
  setStatus(en.status.sending, false);
  if (text !== "" && !typed) $("heard").textContent = en.status.heard(text);
  try {
    const ans = await api.shout({ me, seat, key: newId(), fence, text, loud, name: myName(), ...(typed ? { typed: true } : {}) });
    if ("refused" in ans) {
      setResult(false);
      setStatus(en.status.refused(ans.fence), true);
    } else if ("ok" in ans) {
      showResult(ans);
    } else {
      setStatus(en.status.error, false);
    }
  } catch {
    setStatus(en.status.error, false);
  }
  seat = newId();
  phase = "idle";
  keepStatus = true;
  lastActionAt = Date.now();
  $("holdInk").style.width = "0";
  $("loudInk").style.width = "0";
  await refresh();
}

async function hold(fence: number, leftMs: number, room: Room, how: Support): Promise<void> {
  phase = "holding";
  room.startShout();
  const listening: Listening = listen(how, (text) => ($("heard").textContent = en.status.heard(text)));
  setStatus(en.status.shoutNow, false);
  setResult(false);
  drawButton();
  const startedAt = performance.now();
  const stopAt = startedAt + Math.max(0, leftMs - STOP_BEFORE_MS);
  await new Promise<void>((resolve) => {
    finishNow = resolve;
    const timer = setInterval(() => {
      const t = performance.now();
      $("holdInk").style.width = `${Math.max(0, Math.min(100, ((leftMs - (t - startedAt)) / HOLD_MS) * 100))}%`;
      $("loudInk").style.width = `${Math.min(100, (room.level() / 0.3) * 100)}%`;
      if (t >= stopAt) {
        clearInterval(timer);
        resolve();
      }
    }, 50);
    finishNow = () => {
      clearInterval(timer);
      resolve();
    };
  });
  finishNow = null;
  const text = (await listening.stop()).trim();
  const loud = loudFrom(room.ambient, room.shout);
  room.close();
  await sendShout(fence, text, loud, false);
}

async function press(): Promise<void> {
  if (phase === "holding") {
    finishNow?.();
    return;
  }
  if (phase !== "idle") return;
  lastActionAt = Date.now();
  keepStatus = false;
  setResult(false);
  $("heard").textContent = "";
  // `?say=` (outside the world arena only): the button sends the typed text as if it had been recognised. No microphone is opened.
  if (params.say !== null) {
    await typed();
    return;
  }

  phase = "measuring";
  drawButton();
  support = await prepareSupport();
  drawNotice();
  if (support.kind === "none") {
    phase = "idle";
    setStatus(en.status.noRecognition, false);
    drawButton();
    return;
  }
  if (support.kind === "installing") {
    phase = "idle";
    setStatus(en.status.installing, false);
    drawButton();
    return;
  }
  setStatus(en.status.hush, false);
  let room: Room;
  try {
    room = await openRoom(AMBIENT_MS);
  } catch {
    phase = "idle";
    setStatus(en.status.blocked, false);
    drawButton();
    return;
  }
  phase = "taking";
  drawButton();
  setStatus(en.status.taking, false);
  try {
    const ans = await api.take({ me, seat, key: newId(), name: myName() });
    if ("error" in ans) throw new Error(ans.error);
    if (ans.result === "received" || ans.result === "already-holding") {
      await hold(ans.fence, ans.leftMs, room, support);
      return;
    }
    room.close();
    if (ans.result === "queued") setStatus(en.status.inLine(ans.position), false);
    else {
      seat = newId();
      setStatus(en.status.lost, false);
    }
  } catch {
    room.close();
    setStatus(en.status.error, false);
  }
  phase = "idle";
  await refresh();
}

/** `?say=` (outside the world arena only): one attempt with typed text, as if it had been recognised. For tests and for a desk without a microphone. */
async function typed(): Promise<void> {
  if (params.say === null) return;
  phase = "typed";
  drawButton();
  setStatus(en.status.typedRunning, false);
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    const ans = await api.take({ me, seat, key: newId(), name: myName() }).catch(() => null);
    if (ans && "result" in ans && (ans.result === "received" || ans.result === "already-holding")) {
      await sleep(params.wait);
      await sendShout(ans.fence, params.say, params.loud, true);
      return;
    }
    if (ans && "result" in ans && ans.result === "lost") seat = newId();
    await sleep(1000);
    await refresh();
  }
  phase = "idle";
  setStatus(en.status.error, false);
}

// ---- start -------------------------------------------------------------------------------------------------------------
$("micButton").addEventListener("click", () => void press());
$("cheerButton").addEventListener("click", () => {
  const b = $("cheerButton") as HTMLButtonElement;
  b.disabled = true;
  void api.cheer(me).then(refresh).finally(() => setTimeout(() => (b.disabled = false), 1000));
});

function start(): void {
  // The record stays in its corner: a column beside the stage on a wide screen, collapsed under it on a phone.
  if (matchMedia("(max-width: 899px)").matches) $("recordBox").removeAttribute("open");
  $("recordTitle").textContent = en.record.title;
  $("recordNote").textContent = en.record.note;
  $("hallTitle").textContent = en.hall.title;
  $("footer").textContent = en.footer;
  document.title = en.title;
  if (!params.world) {
    $("arenaNote").hidden = false;
    $("arenaNote").textContent = en.arenaNote(params.arena);
  }
  drawChallenge();
  drawNotice();
  drawSkeleton();
  drawButton();
  void refresh().then(() => {
    if (params.say !== null) setStatus(en.status.typedReady(params.say), false);
  });
}

/** The first visit: five seconds of explanation, skippable. */
function preface(done: () => void): void {
  let seen = false;
  try {
    seen = localStorage.getItem("bone.preface") === "1";
  } catch {
    /* ignore */
  }
  if (seen) return done();
  const box = $("preface");
  box.hidden = false;
  $("prefaceText").textContent = en.preface;
  $("skip").textContent = en.skip;
  const ink = $("prefaceInk");
  const t0 = performance.now();
  let over = false;
  const finish = (): void => {
    if (over) return;
    over = true;
    clearInterval(timer);
    box.hidden = true;
    try {
      localStorage.setItem("bone.preface", "1");
    } catch {
      /* ignore */
    }
    done();
  };
  const timer = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / PREFACE_MS);
    ink.style.width = `${(1 - k) * 100}%`;
    if (k >= 1) finish();
  }, 100);
  $("skip").addEventListener("click", finish);
  ($("skip") as HTMLButtonElement).focus();
}

preface(start);
