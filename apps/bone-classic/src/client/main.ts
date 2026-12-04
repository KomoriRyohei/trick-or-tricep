import { en } from "../copy/en.ts";
import { challengeLink, challengeVerdict, readChallenge } from "../shared/challenge.ts";
import { contestantAt } from "../shared/contestant.ts";
import { loudFrom } from "../shared/loudness.ts";
import { cleanName } from "../shared/names.ts";
import { readParams } from "../shared/params.ts";
import { isLive, nextPollIn } from "../shared/poll.ts";
import { createApi, type ShoutResult, type StateView } from "./api.ts";
import { createPlate } from "./plate.ts";
import { createSound } from "./sound.ts";
import { createTag, type Pending, type ShoutOutcome } from "./tag.ts";
import { hasRecognition, listen, openRoom, prepareSupport, type Listening, type Room, type Support } from "./voice.ts";

const HOLD_MS = 5000;
const AMBIENT_MS = 1000;
/** The page stops listening this long before the hold ends, so the last words and the request arrive in time. */
const STOP_BEFORE_MS = 900;
const PREFACE_MS = 5000;
/** Under this many volume points (of 30) the skeleton remarks that the shout was quiet. A remark only: nothing is scored by it. */
const QUIET_VOLUME = 3;

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
const sound = createSound();
const announce = (text: string): void => {
  $("announce").textContent = text;
};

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
let finishNow: (() => void) | null = null;
/** The plate's red line of refusal, kept until the visitor presses again. */
let plateRefusal = "";
let played = false;
try {
  played = localStorage.getItem("bone.played") === "1";
} catch {
  /* no storage: the how-to shows again next visit */
}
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
/** The X-ray plate: the skeleton, the fuse, the light and the sounds. One animation loop (client/plate.ts). */
/** A line the skeleton's gesture says on the plate (point at the button, "Louder"). While I hold, "Louder" is also the status line. */
let plateSay = "";
function say(text: string | null): void {
  plateSay = text ?? "";
  if (phase === "holding" && !keepStatus) setStatus(text ?? en.status.shoutNow, false);
  drawPlateText();
}
/** The tag team's show is open: the plate's own entry speech for the clock's contestant stays quiet (requirements 22). */
let showOn = false;
const plate = createPlate({ now: () => Date.now() + offset, sound, reduced: () => motionQuery.matches, announce, say, arena: params.arena, speak: (text) => (showOn ? undefined : sound.speak(text)), hush: () => sound.hush() });

/** The tag team (requirements 22): five on the plate, three calls, the crowd, the placing. The camera only finds joints, on this device. */
const tag = createTag({
  arena: params.arena,
  me,
  now: () => Date.now() + offset,
  simpose: params.simpose,
  acc: params.acc,
  simposeRefused: params.simposeRefused,
  cameraAllowed: () => view?.tag?.camera !== false,
  reduced: () => motionQuery.matches,
  announce,
  plate,
  sound,
  onActive: (on) => {
    showOn = on;
    // the page's own layout knows the show is on (on a short phone the name box steps aside to give the five their room)
    document.querySelector("main")!.classList.toggle("show-on", on);
    if (on) sound.hush();
    drawPlateText();
  },
});

/**
 * The joke of an error. The skeleton's own, or the one of the kind on stage when the joke is about its body ("I heard nothing
 * through the wrapping."). The instruction that follows it is the same for every kind (requirements 21.13).
 */
type JokeKey = "quiet" | "nothingHeard" | "moderated" | "noRecognition" | "judgeResting" | "notACall";
const jokeOf = (key: JokeKey): string => en.kindJokes[contestantAt(params.arena, Date.now() + offset).kind]?.[key] ?? en.trouble[key].joke;

function drawStand(): void {
  const a = view?.audience;
  plate.setAudience(a?.shown ?? 0, a?.cheers ?? 0);
  $("standNote").textContent = a ? `${en.audience.here(a.here)}. ${en.audience.cheers(a.cheers)}.` : "";
}

/** What the plate says in words under the skeleton: a refusal, who is shouting, or how to play. One at a time. */
function drawPlateText(): void {
  const m = view?.mic;
  const other = !!m && m.state === "held" && !m.holderIsMe && phase === "idle";
  const showNote = plateRefusal !== "";
  const showCaption = !showNote && (other || plateSay !== "");
  $("plateNote").hidden = !showNote;
  $("plateNote").textContent = plateRefusal;
  $("caption").hidden = !showCaption;
  $("caption").textContent = showCaption ? (plateSay !== "" ? plateSay : en.plate.shouting(m!.holder ?? "Someone")) : "";
  // before the first shout: three numbered steps and an example. After it: one small line. Either way it steps aside for a refusal or a caption
  const busyLine = showNote || showCaption;
  $("howto").hidden = played || busyLine;
  $("howtoLine").hidden = !played || busyLine;
}

function drawRecord(): void {
  const list = $("record");
  list.replaceChildren();
  // the public record, and (for this page only) the attempts of mine that were not entered: "not entered: not a call", never the words
  const rows = [...(view?.notEntered ?? []), ...(view?.record ?? [])].sort((a, b) => b.at - a.at);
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
  if (b) plate.setBelt({ name: b.name, score: b.score, version: b.version });
}

/** Tell the plate who holds the microphone, so the skull turns and the fuse burns for a watcher too. */
function drawMic(): void {
  const m = view?.mic;
  if (!m) return;
  plate.setMic(m.state, m.holderIsMe);
  plate.setQueue(m.waiting);
  if (phase === "idle") plate.watchFuse(m.state === "held" && !m.holderIsMe ? Math.max(0, m.leftMs - (performance.now() - viewAt)) : null);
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

/**
 * An error state: the skeleton's one-line joke, then in plain small text what happened and what to do. Both are in the
 * status line, so `aria-live` reads both and the joke never hides the instruction. The skeleton jokes about itself.
 */
function setTrouble(joke: string, plain: string, red: boolean): void {
  const el = $("status");
  const j = document.createElement("span");
  j.className = "joke";
  j.textContent = joke;
  const p = document.createElement("span");
  p.className = "plain";
  p.textContent = plain;
  el.replaceChildren(j, document.createTextNode(" "), p);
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
  drawBelt();
  drawMic();
  drawPlateText();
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
    if (phase === "idle") setTrouble(en.trouble.network.joke, en.trouble.network.plain, false);
  } finally {
    refreshing = false;
  }
}

function tick(): void {
  drawStatus();
  const now = Date.now();
  const live = view ? isLive({ micState: view.mic.state, position: view.mic.position }, lastActionAt, now) : true;
  const wait = nextPollIn({ lastRefreshAt, lastInteractionAt, visible, live }, now);
  if (wait === 0) void refresh();
}
setInterval(tick, 500);

for (const type of ["pointermove", "click"]) document.addEventListener(type, () => plate.touch(), { passive: true });

function touched(): void {
  plate.touch();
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
/** The score counts up in the plate's one animation loop. */
function countUp(el: HTMLElement, to: number): void {
  if (to === 0) {
    el.textContent = "0";
    return;
  }
  plate.tween(900, (k) => {
    el.textContent = String(Math.round(to * k));
  });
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
  // the skeleton's joke, then in plain words what happened and what to do (voice.md: the joke is on the skeleton)
  if (r.moderated) setTrouble(jokeOf("moderated"), en.trouble.moderated.plain, false);
  else if (r.empty) setTrouble(jokeOf("nothingHeard"), en.trouble.nothingHeard.plain, false);
  // the words did not make sense as a call: the score is shown, the belt stays, nothing is entered (requirements 20.4)
  else if (r.entered === false) setTrouble(jokeOf("notACall"), en.trouble.notACall.plain, false);
  else if (r.parts.volume < QUIET_VOLUME) setTrouble(jokeOf("quiet"), en.trouble.quiet.plain, false);
  else setStatus(en.status.idle, false);
  const rest = $("judgeNote");
  rest.hidden = !(r.judge === "house" && !r.moderated && !r.empty);
  rest.textContent = rest.hidden ? "" : `${jokeOf("judgeResting")} ${en.trouble.judgeResting.plain}`;
  if (challenge) drawChallenge(r.total);
  // the plate: a moderated shout turns the skeleton's back; otherwise the ribs sound the score, then the belt moves or the skeleton shrugs
  if (r.moderated) {
    plateRefusal = en.result.notShown;
    plate.refuse();
  } else {
    plate.score(r.parts, r.total);
    if (!r.took) plate.kept(r.beltScore);
  }
}

// ---- pressing the button -----------------------------------------------------------------------------------------------
async function sendShout(fence: number, text: string, loud: number, typed: boolean): Promise<void> {
  phase = "sending";
  drawButton();
  setStatus(en.status.sending, false);
  if (text !== "" && !typed) $("heard").textContent = en.status.heard(text);
  // in the tag team's show a shout inside a call carries the player's monster, the pose just called and the pose score (a number)
  const pending: Pending | null = tag.beforeShout();
  let settled = false;
  const settle = async (outcome: ShoutOutcome | null): Promise<void> => {
    if (!pending || settled) return;
    settled = true;
    await tag.afterShout(pending, outcome);
  };
  try {
    const ans = await api.shout({
      me,
      seat,
      key: newId(),
      fence,
      text,
      loud,
      name: myName(),
      ...(typed ? { typed: true } : {}),
      ...(pending ? pending.body : {}),
    });
    if ("refused" in ans) {
      await settle(null);
      setResult(false);
      setTrouble(en.trouble.late.joke, en.trouble.late.plain(ans.fence), true);
      plateRefusal = en.status.refused(ans.fence);
      plate.refuse();
    } else if ("ok" in ans) {
      // the crowd reacts BEFORE the number appears (requirements 22.11)
      await settle({ total: ans.total, parts: { bite: ans.parts.bite, form: ans.parts.form, fit: ans.parts.fit }, moderated: ans.moderated, empty: ans.empty, ...(ans.entered === undefined ? {} : { entered: ans.entered }) });
      showResult(ans);
    } else {
      await settle(null);
      setTrouble(en.trouble.network.joke, en.trouble.network.plain, false);
    }
  } catch {
    await settle(null);
    setTrouble(en.trouble.network.joke, en.trouble.network.plain, false);
  }
  seat = newId();
  phase = "idle";
  keepStatus = true;
  lastActionAt = Date.now();
  $("holdInk").style.width = "0";
  $("loudInk").style.width = "0";
  plate.setListening(false);
  if (!played) {
    played = true;
    try {
      localStorage.setItem("bone.played", "1");
    } catch {
      /* ignore */
    }
  }
  await refresh();
}

/** Close the microphone and let the page make sound again (it stays silent while the microphone is open). */
function closeRoom(room: Room): void {
  room.close();
  sound.setMicOpen(false);
}

async function hold(fence: number, leftMs: number, room: Room, how: Support): Promise<void> {
  phase = "holding";
  plate.holdStart(leftMs);
  drawPlateText();
  room.startShout();
  const listening: Listening = listen(how, (text) => ($("heard").textContent = en.status.heard(text)));
  setStatus(en.status.shoutNow, false);
  setResult(false);
  drawButton();
  let early = false;
  const startedAt = performance.now();
  const stopAt = startedAt + Math.max(0, leftMs - STOP_BEFORE_MS);
  await new Promise<void>((resolve) => {
    finishNow = resolve;
    const timer = setInterval(() => {
      const t = performance.now();
      $("holdInk").style.width = `${Math.max(0, Math.min(100, ((leftMs - (t - startedAt)) / HOLD_MS) * 100))}%`;
      $("loudInk").style.width = `${Math.min(100, (room.level() / 0.3) * 100)}%`;
      plate.setLevel(room.level());
      if (t >= stopAt) {
        clearInterval(timer);
        resolve();
      }
    }, 50);
    finishNow = () => {
      early = true;
      clearInterval(timer);
      resolve();
    };
  });
  finishNow = null;
  plate.holdEnd(early);
  const text = (await listening.stop()).trim();
  const loud = loudFrom(room.ambient, room.shout);
  closeRoom(room);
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
  plate.setPressed();
  plateRefusal = "";
  drawPlateText();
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
    setTrouble(jokeOf("noRecognition"), en.trouble.noRecognition.plain, false);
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
    setTrouble(en.trouble.micDenied.joke, en.trouble.micDenied.plain, false);
    drawButton();
    return;
  }
  sound.setMicOpen(true);
  plate.setListening(true);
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
    closeRoom(room);
    if (ans.result === "queued") setTrouble(en.trouble.busy.joke, en.status.inLine(ans.position), false);
    else {
      seat = newId();
      setTrouble(en.trouble.busy.joke, en.trouble.busy.plain, false);
    }
  } catch {
    closeRoom(room);
    setTrouble(en.trouble.network.joke, en.trouble.network.plain, false);
  }
  plate.setListening(false);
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
      plate.setListening(true);
      plate.holdStart(ans.leftMs);
      await sleep(params.wait);
      await sendShout(ans.fence, params.say, params.loud, true);
      return;
    }
    if (ans && "result" in ans && ans.result === "lost") seat = newId();
    await sleep(1000);
    await refresh();
  }
  phase = "idle";
  setTrouble(en.trouble.network.joke, en.trouble.network.plain, false);
}

// ---- start -------------------------------------------------------------------------------------------------------------
$("micButton").addEventListener("click", () => void press());
$("cheerButton").addEventListener("click", () => {
  const b = $("cheerButton") as HTMLButtonElement;
  b.disabled = true;
  plate.myCheer();
  void api.cheer(me).then(refresh).finally(() => setTimeout(() => (b.disabled = false), 1000));
});

// Sound: nothing sounds before the first tap. The switch is always visible and remembered.
const soundSwitch = $("soundSwitch") as HTMLButtonElement;
function drawSound(): void {
  soundSwitch.textContent = sound.on() ? en.sound.on : en.sound.off;
  soundSwitch.setAttribute("aria-pressed", String(sound.on()));
}
soundSwitch.addEventListener("click", () => {
  sound.setOn(!sound.on());
  drawSound();
});
for (const type of ["pointerup", "click", "keydown", "touchend"]) document.addEventListener(type, () => sound.unlock(), { passive: true });

function start(): void {
  // The record stays in its corner: a column beside the stage on a wide screen, collapsed under it on a phone.
  if (matchMedia("(max-width: 899px)").matches) $("recordBox").removeAttribute("open");
  $("recordTitle").textContent = en.record.title;
  $("recordNote").textContent = en.record.note;
  $("hallTitle").textContent = en.hall.title;
  $("footer").textContent = en.footer;
  document.title = en.title;
  drawSound();
  // how to play, on the plate, before the first shout
  $("howtoSteps").replaceChildren(
    ...en.howto.steps.map((text, i) => {
      const li = document.createElement("li");
      const n = document.createElement("b");
      n.textContent = String(i + 1);
      li.append(n, ` ${text}`);
      return li;
    }),
  );
  $("howtoLine").textContent = en.howtoLine;
  drawPlateText();
  plate.start();
  if (!params.world) {
    $("arenaNote").hidden = false;
    $("arenaNote").textContent = en.arenaNote(params.arena);
  }
  // `?pose=auto` is for test arenas: in the world it is ignored, and the plate says so for a while
  if (params.simposeRefused) {
    plateSay = en.tag.simRefused;
    drawPlateText();
    setTimeout(() => {
      if (plateSay === en.tag.simRefused) {
        plateSay = "";
        drawPlateText();
      }
    }, 8000);
  }
  drawChallenge();
  drawNotice();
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
