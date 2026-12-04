/**
 * The hall's page (requirements 23): one link is one contest; a person steps on stage or takes a seat; the two views are drawn from
 * one state answer. Only this file touches the DOM for the hall. Decisions are in `shared/` (the poll rhythm is `hallPollMs`).
 * Step 1: the places, the house entrants, the two views and the polling. Rounds and cheers come with step 2, the camera with step 3.
 */
import { COSTUME, hall } from "../copy/hall.ts";
import { hallPollMs, newContestId, validToken } from "../shared/contest.ts";
import { KINDS } from "../shared/kinds.ts";
import { readHallParams } from "../shared/hallparams.ts";
import type { WirePose } from "../shared/posedata.ts";
import { hearCheer } from "./cheer.ts";
import { createAthlete } from "./hallcamera.ts";
import { centreOf, lineupOf, slotsOf } from "../shared/lineup.ts";
import { freePose } from "../shared/round.ts";
import { crowdOf, kindOfPerson, litSeats, SEAT_ROWS, SEATS, sceneOf, seatOfPerson, type Scene } from "../shared/scene.ts";
import { costumeSvg, crowdSvg, curtainSvg, fanSvg, frontRowSvg, judgeSvg, seatedSvg, seatRowsSvg, type DrawnContestant, type JudgeId } from "./halldraw.ts";
import { flyWords, onShownCheer, renderRound, type RoundView } from "./hallround.ts";

interface PlaceInfo {
  place: number;
  number: number;
  fence: number;
  house: boolean;
  name: string;
  kind: string;
  mine: boolean;
  contestant: DrawnContestant;
  /** The athlete's joint numbers, relayed by the server (23.31). Null for the house and for an athlete without a camera. */
  pose: WirePose | null;
}
interface StateView {
  now: number;
  c: string;
  me: { place: number | null; role: string };
  places: PlaceInfo[];
  /** Who is seated: the name, the favourite place (or none) and the seat the hall gave them (25.6, 25.7). */
  audience: { name: string; fav: number | null; seat: number }[];
  here: number;
  held?: boolean;
  judge?: "ai" | "house";
  round?: RoundView | null;
  /** The camera option is offered (`TAG_CAMERA`; 23.32). */
  camera?: boolean;
}

interface CheerAnswer {
  ok?: boolean;
  shown?: boolean;
  total?: number;
  comment?: string;
  refused?: boolean;
  reason?: string;
  waitMs?: number;
  error?: string;
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const esc = (s: string): string => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

// ---- the contest in the address (23.1) -----------------------------------------------------------------------------------------
const params = readHallParams(location.search);
let contest = params.c;
if (contest === null) {
  contest = newContestId(Math.random);
  const u = new URL(location.href);
  u.searchParams.set("c", contest);
  history.replaceState(null, "", u);
}
const C: string = contest;
const link = new URL(location.href);
link.search = `?c=${C}`;

/** A random id made in the browser, kept for this tab only. `?me=` lets one machine be several people. */
function makeMe(): string {
  if (params.me !== null) return params.me;
  const saved = sessionStorage.getItem("hall.me");
  if (saved !== null && validToken(saved)) return saved;
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  const id = [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 16);
  sessionStorage.setItem("hall.me", id);
  return id;
}
const me = makeMe();
const newKey = (): string => {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("");
};

// ---- the server (words and numbers only) ---------------------------------------------------------------------------------------
async function send<T>(path: string, body?: unknown): Promise<T> {
  const url = `/api/hall/${path}${path.includes("?") ? "&" : "?"}c=${C}`;
  const res = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (await res.json()) as T;
}

// ---- what the person chose -------------------------------------------------------------------------------------------------------
let role: "stage" | "seat" | null = null;
let myName = "";
let myKind: string = params.kind;
let wantedPlace: number | undefined;
let favourite: number | null = null;
let latest: StateView | null = null;
let lastTouch = Date.now();
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let simulated = false;
let offline = false;
let cheering = false;
let finishNow: (() => void) | null = null;
let cloud = false;
let typedSent = false;
/** The athlete's own pose pipeline (the camera, or the simulated one of `?pose=auto`). The picture is never kept or sent. */
const athlete = createAthlete({ simulated: params.simpose, acc: params.acc });
let athleteTimer: ReturnType<typeof setInterval> | null = null;
let athleteBeat = 0;

/** The key of the call now, and the called pose while the athletes hold it (null otherwise). */
function callNow(): { key: string; pose: string | null } {
  const r = latest?.round;
  // no pose is called during the number call (25.14)
  if (!r || !r.running || r.intro === true) return { key: "idle", pose: null };
  return { key: `${r.n}:${r.call}`, pose: r.phase === "hold" || r.phase === "call" ? (r.pose?.id ?? null) : null };
}

function stopCamera(): void {
  athlete.stop();
  if (athleteTimer) clearInterval(athleteTimer);
  athleteTimer = null;
  $("cameraButton").hidden = role !== "stage" || params.simpose || latest?.camera === false;
}

/** About ten looks a second at the newest joints; the stage monitor follows them four times a second. */
function startAthleteLoop(): void {
  if (athleteTimer) return;
  athleteTimer = setInterval(() => {
    if (document.hidden || role !== "stage") return;
    const c = callNow();
    athlete.poll(performance.now(), c.key, c.pose);
    athleteBeat = (athleteBeat + 1) % 3;
    const mine = latest?.places.find((p) => p.mine);
    if (athleteBeat === 0 && mine && athlete.state() === "on") {
      $("monitorPic").innerHTML = costumeSvg(mine.contestant, latest ? poseFor(latest, mine.place) : null, `Your costume on the stage monitor: ${entrantLabel(mine)}`, athlete.wire());
    }
  }, 100);
}

async function useCamera(): Promise<void> {
  say(hall.cameraNote);
  const st = await athlete.start();
  if (st === "on") {
    $("cameraButton").hidden = true;
    say(hall.cameraOn);
    startAthleteLoop();
    return;
  }
  const t = hall.cameraTrouble[st];
  say(t ? `${t.joke} ${t.plain}` : hall.cameraNote, true);
}

function say(text: string, red = false): void {
  const el = $("status");
  el.textContent = text;
  el.className = red ? "small red" : "small mute";
}

// ---- the chooser (23.2) and the shared link (23.1) ------------------------------------------------------------------------------
function showChooser(): void {
  $("plate").hidden = true;
  $("controls").hidden = true;
  $("leaveButton").hidden = true;
  $("chooser").hidden = false;
  $("shareBox").hidden = false;
  $("screen").hidden = false;
  if (timer) clearTimeout(timer);
  role = null;
}

function fillStatic(): void {
  $("tagline").textContent = hall.tagline;
  $("partHead").textContent = hall.partHead;
  $("nameLabel").textContent = hall.nameLabel;
  ($("nameField") as HTMLInputElement).placeholder = hall.namePlaceholder;
  $("stageButton").textContent = hall.stage;
  $("seatButton").textContent = hall.seat;
  $("costumeHead").textContent = hall.costumeHead;
  $("houseNote").textContent = hall.houseNote;
  $("shareHead").textContent = hall.shareHead;
  $("shareHint").textContent = hall.shareHint;
  $("shareLink").textContent = link.href;
  $("copyButton").textContent = hall.copy;
  const sb = $("shareButton");
  sb.textContent = hall.share;
  if (typeof navigator.share === "function") sb.hidden = false;
  $("costumes").innerHTML = KINDS.map((k) => `<button type="button" data-kind="${k}" aria-pressed="${k === myKind ? "true" : "false"}">${esc(COSTUME[k]!.short)}<br><span class="small">${esc(COSTUME[k]!.flaw)}</span></button>`).join("");
  // the three judges at their table: seen from the seats (their backs) and from the stage (their faces, name plates on the table)
  const judges = hall.judges;
  $("seatJudges").innerHTML = judges.map((j) => `<div class="judge">${judgeSvg(j.id as JudgeId, "back", j.name)}</div>`).join("");
  $("stageJudges").innerHTML = judges.map((j) => `<div class="judge">${judgeSvg(j.id as JudgeId, "front", j.name)}</div>`).join("");
  // the stage with its curtain (from the seats), the curved rows of seats (from the stage), the row in front of the audience
  $("seatBg").innerHTML = curtainSvg();
  $("stageBg").innerHTML = seatRowsSvg(SEAT_ROWS.map((r) => r.y + 8));
  $("frontRow").innerHTML = frontRowSvg();
  for (const f of document.querySelectorAll(".footlights")) f.innerHTML = "<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>";
}

// ---- drawing the two views ------------------------------------------------------------------------------------------------------
const drawn: string[] = [];
/** Where each person seated sits on the athlete's screen (percent of the scene), for the words that fly from their seat. */
let seatPos = new Map<string, { x: number; y: number }>();

function entrantLabel(p: PlaceInfo): string {
  const suit = COSTUME[p.kind]?.suit ?? "a costume";
  return `Number ${p.number}, ${p.name}, wearing ${suit}${p.house ? ", a house entrant" : ""}`;
}

/** The scene of a view for a state (requirements 23.38 to 23.42): everything is in it with or without a round. */
function sceneFor(view: "stage" | "seat", s: StateView): Scene {
  // in the number call nobody is posing yet: the five stand at ease (25.14)
  return sceneOf(view, { audience: s.audience.length, round: s.round ? { running: s.round.running, phase: s.round.phase, poseId: s.round.intro === true ? null : (s.round.pose?.id ?? null) } : null });
}

/** The pose an entrant strikes by itself now: the called pose, or in the posedown its own free pose, changing every few seconds (25.15). */
function poseFor(s: StateView, place: number): string | null {
  const id = sceneFor("seat", s).entrantPose;
  if (id !== "posedown" || !s.round) return id;
  return freePose(C, s.round.n, place, Math.floor((s.round.msInCall ?? 0) / 3500));
}

/** Slide the five into the line-up (25.10 to 25.12): the DOM order stays the order of the numbers; only the positions change. */
let lineupOrderNow: number[] = [0, 1, 2, 3, 4];
function drawLineup(s: StateView): void {
  const order = lineupOf(s.round?.calls ?? []);
  const slots = slotsOf(order);
  const prev = lineupOrderNow;
  lineupOrderNow = order;
  for (const btn of document.querySelectorAll<HTMLElement>("#seatStage .entrant")) {
    const place = Number(btn.dataset.place);
    const diff = (slots[place] ?? place) - place;
    btn.style.setProperty("--slide", diff === 0 ? "0px" : `calc(${diff} * (100% + 2px))`);
  }
  const strip = $("lineup");
  const mine = s.me.place;
  // the tokens stay in the DOM in the order of their numbers, so that they slide instead of being redrawn
  if (strip.children.length !== 5) strip.innerHTML = [0, 1, 2, 3, 4].map((p) => `<b class="tk" data-place="${p}" style="--slot:${p}">${p + 1}</b>`).join("");
  for (const tk of strip.querySelectorAll<HTMLElement>(".tk")) {
    const p = Number(tk.dataset.place);
    tk.style.setProperty("--slot", String(slots[p]));
    tk.classList.toggle("me", p === mine);
  }
  const numbers = order.map((p) => p + 1);
  strip.setAttribute("aria-label", hall.lineupOrder(numbers, mine === null ? null : mine + 1));
  // the line-up in text, for both views, when the centre changes after a score (25.11)
  const said = centreOf(prev) !== centreOf(order) && (s.round?.calls.length ?? 0) > 0 ? `${hall.lineupMove(centreOf(order) + 1)} ` : "";
  const line = `${said}${hall.lineupOrder(numbers, role === "stage" && mine !== null ? mine + 1 : null)}`;
  if ($("lineupLine").dataset.order !== order.join(",")) {
    $("lineupLine").dataset.order = order.join(",");
    $("lineupLine").textContent = line;
  }
}

function drawSeatView(s: StateView): void {
  const host = $("seatStage");
  if (host.children.length !== s.places.length) {
    host.innerHTML = s.places.map((p) => `<button type="button" class="entrant" data-place="${p.place}"></button>`).join("");
    drawn.length = 0;
  }
  s.places.forEach((p, i) => {
    const btn = host.children[i] as HTMLElement;
    // while a round runs every costume strikes the called pose by itself (in the posedown, a pose of its own); between rounds they
    // stand at ease; a person with a camera moves with their own joints (23.3, 23.32). The scene is whole from the first state.
    const poseId = poseFor(s, p.place);
    const sig = `${p.fence}|${p.name}|${p.house}|${p.mine}|${poseId}|${p.pose ? `${p.pose.pts.join(",")}|${p.pose.tilt}` : ""}`;
    if (drawn[i] !== sig) {
      drawn[i] = sig;
      btn.className = `entrant${p.mine ? " mine" : ""}`;
      btn.setAttribute("aria-label", entrantLabel(p));
      btn.innerHTML = `<svg class="fav" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 L25 15 L38 16 L28 24.5 L31.5 37 L20 30 L8.5 37 L12 24.5 L2 16 L15 15 Z" fill="var(--accent1)" stroke="var(--outline)" stroke-width="3" stroke-linejoin="round"/></svg><div class="pic">${costumeSvg(p.contestant, poseId, entrantLabel(p), p.pose, true)}</div><div class="num">No. ${p.number}</div><div class="who">${esc(p.name)}</div><div class="tag">${p.house ? hall.houseLabel : esc(COSTUME[p.kind]?.short ?? "")}</div>`;
    }
    btn.setAttribute("aria-pressed", favourite === p.place ? "true" : "false");
  });
  drawLineup(s);
  // the spot is on the favourite, the others are dimmer
  $("seatStage").classList.toggle("has-fav", favourite !== null);
  $("plateText").textContent = favourite === null ? `${hall.seatHint} ${hall.none}` : hall.favourite(favourite + 1);
}

function drawStageView(s: StateView): void {
  const seats = $("stageSeats");
  const people = s.audience;
  const mine = s.places.find((p) => p.mine);
  // the seated people whose favourite is my place are lit and hold up a fan with my number (25.8)
  const lit = litSeats(people, s.me.place);
  const sig = JSON.stringify([people.map((a) => [a.name, a.seat]), lit]);
  // each seat holds a person, drawn as a small costume character with the name under it, or a member of the crowd (25.5, 25.6)
  if (drawn[8] !== sig) {
    drawn[8] = sig;
    const taken = people.map((a) => seatOfPerson(a.seat));
    seatPos = new Map(people.map((a, i) => [a.name, { x: SEATS[taken[i]!]!.x, y: SEATS[taken[i]!]!.y }]));
    const at = (i: number): string => `left:${SEATS[i]!.x.toFixed(2)}%;top:${SEATS[i]!.y.toFixed(2)}%;--s:${SEATS[i]!.s}`;
    const crowd = crowdOf(C, taken).map((m) => `<div class="empty crowd r${SEATS[m.seat]!.row}" style="${at(m.seat)}">${crowdSvg(m.tone, m.fan, m.light)}</div>`);
    const seated = people.map((a, i) => {
      const isLit = lit.includes(i);
      return `<div class="head r${SEATS[taken[i]!]!.row}${isLit ? " lit" : ""}" data-seat="${taken[i]}" style="${at(taken[i]!)}">${isLit && mine ? fanSvg(mine.place + 1) : ""}${seatedSvg(kindOfPerson(a.name), a.name)}<span>${esc(a.name)}</span></div>`;
    });
    // back rows first, so that a nearer figure is drawn over a farther one
    const byRow = [...crowd, ...seated].sort((a, b) => Number(/ r(\d)/.exec(a)?.[1] ?? 0) - Number(/ r(\d)/.exec(b)?.[1] ?? 0));
    seats.innerHTML = byRow.join("") + (people.length === 0 ? `<span class="seatsnone">${hall.noOne}</span>` : "");
  }
  $("supporters").textContent = mine ? hall.supporters(lit.map((i) => people[i]!.name)) : "";
  drawLineup(s);
  const monitor = $("monitor");
  if (mine) {
    monitor.hidden = false;
    // the monitor shows what the hall sees. With the camera on, the athlete loop redraws it from the local joints (about 4 a second).
    const poseId = poseFor(s, mine.place);
    const monitorSig = `${mine.fence}|${mine.name}|${poseId}`;
    if (drawn[9] !== monitorSig && athlete.state() !== "on") {
      drawn[9] = monitorSig;
      $("monitorPic").innerHTML = costumeSvg(mine.contestant, poseId, `Your costume on the stage monitor: ${entrantLabel(mine)}`, null);
    }
    $("stageText").textContent = `${hall.yourPlace(mine.place + 1)} ${hall.privacyStage}${athlete.state() === "on" && athlete.upperOnly() ? ` ${hall.upperOnly}` : ""}`;
  } else {
    monitor.hidden = true;
    $("stageText").textContent = hall.lost;
  }
}

function drawCheerButton(s: StateView): void {
  const b = $("cheerButton") as HTMLButtonElement;
  b.hidden = role !== "seat";
  // no cheer is taken during the number call (25.14)
  const running = s.round?.running === true && s.round.intro !== true;
  b.disabled = !cheering && (favourite === null || !running);
  b.textContent = cheering ? hall.cheering : favourite === null ? hall.cheerPick : hall.cheerFor(favourite + 1);
}

function render(s: StateView): void {
  latest = s;
  if (role === "seat") drawSeatView(s);
  // the round: the call, the judges, the marks, the words from the seats, the placing (23.19 to 23.24)
  const focus = role === "seat" ? favourite : (s.me.place ?? null);
  renderRound(s.round, s.now, focus, role === "stage" ? (s.me.place ?? null) : null);
  if (role !== null) drawCheerButton(s);
  maybeTypedCheer(s);
  if (role === "stage") {
    $("cameraButton").hidden = params.simpose || s.camera === false || athlete.state() === "on";
    drawStageView(s);
    // a stage person whose place is gone is told, and may step on again (23.9)
    if (s.me.place === null) {
      say(hall.lost, true);
      $("leaveButton").textContent = hall.stepAgain;
    }
  }
}

// ---- polling (23.18) --------------------------------------------------------------------------------------------------------------
async function tick(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (role === null) return;
  const inRound = latest?.round?.running === true;
  // a round counts as a touch: the poll does not stop while one is running (23.18)
  if (inRound) lastTouch = Date.now();
  const delay = hallPollMs({ hidden: document.hidden, inRound, idleMs: Date.now() - lastTouch });
  if (delay === null) {
    paused = !document.hidden;
    if (paused) say(hall.paused);
    return;
  }
  paused = false;
  try {
    // an athlete's request is the heartbeat and the state in one; a seat only asks for the state
    // a simulated athlete (`?pose=auto&acc=NN`) reports a pose score of NN in the hold; the camera takes its place in step 3
    const heartbeat: Record<string, unknown> = { me };
    if (role === "stage") {
      const call = callNow();
      const camera = athlete.state() === "on";
      // the pose SCORE, a number: a simulated athlete says its accuracy; a camera says the best sustained match of this call.
      // Without a camera nothing is sent, and the server stages the number (23.23).
      if (inRound && call.pose !== null) {
        const score = simulated ? params.acc : camera ? athlete.score(call.key) : null;
        if (score !== null) heartbeat.pose = score;
      }
      // the joint numbers, never a picture (23.31): at most one set per heartbeat, which is at most twice a second
      if (camera) heartbeat.joints = athlete.wire();
    }
    // a seat's heartbeat carries its favourite place (a number from 0 to 4, or `none`), so that the athletes can see who cheers for them (25.7)
    const s = role === "stage" ? await send<StateView>("beat", heartbeat) : await send<StateView>(`state?me=${encodeURIComponent(me)}&fav=${favourite === null ? "none" : favourite}`);
    if (role !== null) render(s);
    if (offline) {
      offline = false;
      say("");
    }
  } catch {
    offline = true;
    say(hall.offline, true);
  }
  if (role !== null) timer = setTimeout(() => void tick(), delay);
}

function touched(): void {
  lastTouch = Date.now();
  if (paused && role !== null) void tick();
}

// ---- entering ----------------------------------------------------------------------------------------------------------------------
function enter(as: "stage" | "seat"): void {
  role = as;
  $("screen").hidden = true;
  $("plate").hidden = false;
  $("controls").hidden = false;
  // the camera opens only after a tap (23.32); a simulated athlete has none and starts its loop at once
  $("cameraButton").hidden = as !== "stage" || params.simpose || latest?.camera === false;
  $("cameraButton").textContent = hall.camera;
  if (as === "stage" && params.simpose) {
    void athlete.start();
    startAthleteLoop();
  }
  $("seatView").hidden = as !== "seat";
  $("stageView").hidden = as !== "stage";
  const leave = $("leaveButton");
  leave.hidden = false;
  leave.textContent = as === "stage" ? hall.leave : hall.leaveSeat;
  say(as === "stage" ? hall.privacyStage : hall.privacySeat);
  drawn.length = 0;
  void tick();
}

async function takeSeat(): Promise<void> {
  myName = ($("nameField") as HTMLInputElement).value;
  const ans = await send<{ name: string }>("join", { me, role: "seat", name: myName });
  myName = ans.name;
  enter("seat");
}

type StepAnswer = { result: "placed" | "already"; place: number; fence: number } | { result: "taken"; offered: number | null } | { result: "full" };

async function stepOn(): Promise<void> {
  myName = ($("nameField") as HTMLInputElement).value || params.name || "";
  await send("join", { me, role: "stage", name: myName });
  const ans = await send<StepAnswer>("step", { me, key: newKey(), kind: myKind, name: myName, ...(wantedPlace === undefined ? {} : { place: wantedPlace }), ...(simulated ? { simulated: true } : {}) });
  if (ans.result === "placed" || ans.result === "already") {
    wantedPlace = undefined;
    enter("stage");
    return;
  }
  if (ans.result === "taken") {
    // two people reached for the same place: this one is told, and offered the next free one (23.6)
    wantedPlace = ans.offered ?? undefined;
    showChooser();
    say(hall.taken(ans.offered), true);
    return;
  }
  showChooser();
  say(hall.full, true);
}

async function leaveNow(): Promise<void> {
  const was = role;
  stopCamera();
  if (was === "stage") await send("leave", { me });
  showChooser();
  say("");
}

// ---- the round and the cheers --------------------------------------------------------------------------------------------------------
async function startRound(): Promise<void> {
  const ans = await send<{ started?: boolean; error?: string }>("start", { me });
  if (ans.error === "join-first") say(hall.needPart, true);
  else say(ans.started === false ? hall.startRunning : "");
  lastTouch = Date.now();
  void tick();
}

function saySeat(text: string): void {
  say(cloud ? `${text} ${hall.cloudNotice}` : text);
}

function showCheerAnswer(a: CheerAnswer): void {
  if (a.refused) {
    say(a.reason === "stale" ? hall.stale : a.reason === "cooldown" ? hall.coolRefused : hall.noRound, true);
  } else if (a.shown === true) say(hall.cheerResult(a.total ?? 0, a.comment ?? ""));
  else say(hall.notShown);
}

/** Send one cheer for `place`: the words and one loudness number, the place and the fence it was aimed at (23.25). */
async function sendCheer(place: number, fence: number, text: string, loud: number, typed: boolean): Promise<void> {
  const a = await send<CheerAnswer>("cheer", { me, key: newKey(), place, fence, text, loud, name: myName, ...(typed ? { typed: true } : {}) });
  showCheerAnswer(a);
  void tick();
}

async function doCheer(): Promise<void> {
  if (cheering) {
    // a second tap ends the shout early
    finishNow?.();
    return;
  }
  if (role !== "seat" || favourite === null || latest?.round?.running !== true || latest.round.intro === true) return;
  const place = favourite;
  const fence = latest.places[place]!.fence;
  cheering = true;
  drawCheerButton(latest);
  try {
    const { heard, finish } = await hearCheer(saySeat, (s) => {
      cloud = s.kind === "cloud";
    });
    finishNow = finish;
    const h = await heard;
    if ("problem" in h) say(h.problem === "denied" ? hall.micRefused : hall.noRecognition, true);
    else if (h.text === "") say(hall.notShown);
    else await sendCheer(place, fence, h.text, h.loud, false);
  } finally {
    cheering = false;
    finishNow = null;
    if (latest) drawCheerButton(latest);
  }
}

/** `?role=seat&say=<text>&loud=NN&for=<place>`: one typed cheer, once, as soon as a round is running (23.35). Marked typed in the record. */
function maybeTypedCheer(s: StateView): void {
  // the typed cheer waits for the first pose: none is taken in the number call (25.14)
  if (typedSent || role !== "seat" || params.say === null || params.forPlace === null || s.round?.running !== true || s.round.intro === true) return;
  typedSent = true;
  favourite = params.forPlace;
  const p = s.places[params.forPlace];
  if (p) void sendCheer(p.place, p.fence, params.say, params.loud, true);
}

// ---- wiring ----------------------------------------------------------------------------------------------------------------------------
function wire(): void {
  fillStatic();
  $("copyButton").addEventListener("click", () => {
    const done = (): void => {
      $("copyButton").textContent = hall.copied;
    };
    // the link is shown as text that is one tap to select, for a browser that will not copy
    const pick = (): void => window.getSelection()?.selectAllChildren($("shareLink"));
    if (navigator.clipboard) void navigator.clipboard.writeText(link.href).then(done, pick);
    else pick();
  });
  $("shareButton").addEventListener("click", () => {
    void navigator.share({ title: hall.title, url: link.href }).catch(() => undefined);
  });
  $("stageButton").addEventListener("click", () => {
    const pick = $("costumePick");
    if (pick.hidden) {
      pick.hidden = false;
      $("stageButton").textContent = hall.stage + " ▸";
      return;
    }
    void stepOn();
  });
  $("seatButton").addEventListener("click", () => void takeSeat());
  $("costumes").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button[data-kind]") as HTMLElement | null;
    if (!b) return;
    myKind = b.dataset.kind ?? "skeleton";
    for (const x of $("costumes").children) x.setAttribute("aria-pressed", (x as HTMLElement).dataset.kind === myKind ? "true" : "false");
  });
  $("seatStage").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button[data-place]") as HTMLElement | null;
    if (!b) return;
    favourite = Number(b.dataset.place);
    if (latest) {
      drawSeatView(latest);
      drawCheerButton(latest);
      renderRound(latest.round, latest.now, favourite, null);
      // the favourite goes out with the next state request: now, so that the athlete sees the supporter at once
      void tick();
    }
  });
  $("leaveButton").addEventListener("click", () => void leaveNow());
  $("startButton").addEventListener("click", () => void startRound());
  $("cheerButton").addEventListener("click", () => void doCheer());
  // the words from the seats fly up on the athlete's screen, from the seat of the person who shouted (23.28)
  onShownCheer((c) => {
    if (role !== "stage") return;
    // from the seat of the person who shouted (a seat that is not drawn: from the middle of the back rows)
    const slot = seatPos.get(c.name);
    flyWords($("flyLayer"), $("stageBox"), slot ? { x: slot.x, y: slot.y } : { x: 40, y: 12 }, c);
  });
  document.addEventListener("pointerdown", touched);
  document.addEventListener("keydown", touched);
  $("cameraButton").addEventListener("click", () => void useCamera());
  document.addEventListener("visibilitychange", () => {
    // every camera track is released when the tab is hidden (23.32); the athlete taps to turn it on again
    if (document.hidden) stopCamera();
    else if (role !== null) {
      if (role === "stage" && params.simpose) {
        void athlete.start();
        startAthleteLoop();
      }
      void tick();
    }
  });
  window.addEventListener("pagehide", stopCamera);
}

wire();
showChooser();
if (params.role === null) {
  if (typeof params.name === "string") ($("nameField") as HTMLInputElement).value = params.name;
} else {
  // a desk or a script: `?role=stage&pose=auto` or `?role=seat` skips the chooser. Simulated is marked in the record (23.35).
  if (params.name !== null) ($("nameField") as HTMLInputElement).value = params.name;
  if (params.role === "stage") {
    simulated = params.simpose;
    void stepOn();
  } else void takeSeat();
}
