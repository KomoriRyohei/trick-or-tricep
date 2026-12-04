/**
 * The tag team's show (requirements 22): one device, two people. The athlete poses in front of the camera (or a simulated
 * athlete does, `?pose=auto`, test arenas only), the caller shouts into the one microphone. Five monsters stand on the plate: the
 * player's and four rivals. The head judge calls three poses, the crowd reacts to every call before its number appears, and a head
 * judge who is easily swayed by the crowd announces the places.
 *
 * Every decision is a pure function in `shared/` (`roundPlan`, `stepAt`, `poseScore`, `bestSustained`, `crowdBand`, `crowdAt`,
 * `hallOf`, `layoutFor`, `placeFive`); this file is the DOM around them. The camera picture is never shown, drawn or kept: only joint
 * numbers come out of `camera.ts`, and they stay in this page. What goes to the server is a pose SCORE (one number) with the shout.
 * Animation is written from the plate's one loop (`plate.onFrame`, `plate.tween`).
 */
import { en } from "../copy/en.ts";
import { KEYS, TARGETS, UPPER_KEYS, bestSustained, poseScore, type Sample } from "../shared/angles.ts";
import { crowdAt, crowdBand, CROWD_MS, type Band, type CrowdLook } from "../shared/crowd.ts";
import { anglesFromLandmarks, figureFromLandmarks, neutralJoints, smoothJoints, stanceOf, type Joints } from "../shared/figure.ts";
import type { Contestant } from "../shared/contestant.ts";
import { hallOf, layoutFor, type Box, type Hall } from "../shared/hall.ts";
import { KINDS, type Kind } from "../shared/kinds.ts";
import { FIT_LAST, MAX_TOTAL, fitStep, placeFive, playerTotal, stagedTotal, type Entry } from "../shared/placing.ts";
import { POSES, setIndexAt } from "../shared/poses.ts";
import { REST, simulatedLandmarks } from "../shared/simpose.ts";
import { CALL_COUNT, JOINTS, LEAD_MS, callAt, cameraOffered, guideKey, inWindow, leadStep, roundPlan, stepAt, type Plan } from "../shared/tag.ts";
import type { Plate } from "./plate.ts";
import type { Sound } from "./sound.ts";
import { buildSkeleton, renderSkeleton } from "./skeleton.ts";
import { openCamera, type CameraSource } from "./camera.ts";

export interface TagOptions {
  arena: string;
  me: string;
  /** Server time in milliseconds. */
  now(): number;
  /** `?pose=auto` in a test arena, and how well the simulated athlete performs (0 to 100). */
  simpose: boolean;
  acc: number;
  /** `?pose=auto` was asked for in the world arena: it is refused, and the plate says so. */
  simposeRefused: boolean;
  /** The server allows the camera option (`TAG_CAMERA`). */
  cameraAllowed(): boolean;
  reduced(): boolean;
  announce(text: string): void;
  plate: Plate;
  sound: Sound;
  /** The show opened or closed (the page keeps the plate's own entry speech quiet while it is on). */
  onActive(on: boolean): void;
}

/** What one shout in the show carries to the server, and what the page keeps to place the result. */
export interface Pending {
  /** The call the shout belongs to (0 to 2). */
  index: number;
  body: { tag: { kind: string; set: number; pose: string }; pose?: number; simpose?: true };
}

export interface ShoutOutcome {
  total: number;
  parts: { bite: number; form: number; fit: number };
  moderated: boolean;
  empty: boolean;
  /** False when the words were not a call the belt could take. */
  entered?: boolean;
}

type Mode = "camera" | "sim" | "none";
type Phase = "off" | "choose" | "lead" | "round" | "placing";

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const SAMPLE_MS = 66;
const DRAW_MS = 100;
const MAX_SAMPLES = 240;
/** The athlete gets this long to get into the picture before the round starts without them, and this long once found. */

const PRIDE = 0.5;
/** After a camera that did not work, the first call is made this long after the words about it appear (time to read the joke and the plain words). */
const FAILED_LEAD_MS = 8000;

export function createTag(o: TagOptions) {
  const stage = $("stage");
  const show = $("show");
  const figs = $("figs");
  const calledEl = $("calledPose");
  const guide = $("guide");
  const guideAthlete = $("guideAthlete");
  const guideCaller = $("guideCaller");
  const crowdLine = $("crowdLine");
  const choose = $("choose");
  const placing = $("placing");
  const button = $("showButton") as HTMLButtonElement;
  const cameraBox = $("cameraBox");
  const cameraLine = $("cameraLine");
  const cameraAbandon = $("cameraAbandon") as HTMLButtonElement;
  /** Are the legs scored? Only when the whole body was in the picture at the start; otherwise the upper body alone is (requirements 22.34). */
  let scoreLegs = true;
  let upperSince: number | null = null;
  const bigScore = $("bigScore");

  /** The camera's state in the show: loading the model, waiting for the camera, searching for the athlete, or failed. */
  type CamState = "off" | "loading" | "searching" | "failed";
  let camState: CamState = "off";
  let noneSince: number | null = null;
  let foundShown = "";
  /** Counts every opening, ending and change of way of the show: a camera that finishes loading for an old one is let go. */
  let session = 0;
  let bigTimer: ReturnType<typeof setTimeout> | null = null;

  let phase: Phase = "off";
  let mode: Mode = "none";
  let kind: Kind = "skeleton";
  let hall: Hall | null = null;
  let plan: Plan | null = null;
  let set = 0;
  let cam: CameraSource | null = null;
  let joints: Joints = neutralJoints();
  let seen: boolean[] = [];
  let poseScores: (number | null)[] = [];
  let callScores: number[] = [];
  let callTaken: boolean[] = [];
  let missedSaid: boolean[] = [];
  let samples: Sample[][] = [];
  let inflight = 0;
  let lastSampleAt = -1e9;
  let lastDrawAt = -1e9;
  let lastKey = "";
  let rivalKey = "";
  let guideShown = "";
  let calledShown = "";
  let enoughSince: number | null = null;
  let leadAt = 0;
  let playerFig: HTMLElement | null = null;
  let rivalFigs: HTMLElement[] = [];
  let outline: SVGElement | null = null;
  const landmarkCache = new Map<string, unknown[]>();

  const active = (): boolean => phase !== "off";

  // ---- the figures --------------------------------------------------------------------------------------------------
  const place = (el: HTMLElement, b: Box): void => {
    el.style.left = `${(b.x * 100).toFixed(2)}%`;
    el.style.top = `${(b.y * 100).toFixed(2)}%`;
    el.style.width = `${(b.w * 100).toFixed(2)}%`;
    el.style.height = `${(b.h * 100).toFixed(2)}%`;
  };

  /** The layout follows the width the CSS follows (the layout viewport), and is made again whenever the plate changes size. */
  function applyLayout(): void {
    if (!playerFig) return;
    const lay = layoutFor(document.documentElement.clientWidth || window.innerWidth);
    show.setAttribute("data-layout", lay.row ? "row" : "phone");
    place(playerFig, lay.player);
    rivalFigs.forEach((f, i) => place(f, lay.rivals[i]!));
    if (phase === "placing") fitPlacing();
  }

  /**
   * The placing panel scales its type down a step at a time until it fits the plate, whatever the names and the lines are (requirements
   * 22.36): the size to start from is estimated (`fitStep`), then the real panel is measured and goes down while it would still overflow.
   */
  function fitPlacing(): void {
    if (placing.hidden) return;
    const texts = [$("placingSum").textContent ?? "", $("placingBias").textContent ?? "", $("rivalsLabel").textContent ?? "", $("poseNote").hidden ? "" : ($("poseNote").textContent ?? "")];
    let step = fitStep(stage.clientHeight, stage.clientWidth, texts);
    placing.setAttribute("data-fit", String(step));
    while (step < FIT_LAST && placing.scrollHeight > placing.clientHeight + 1) {
      step += 1;
      placing.setAttribute("data-fit", String(step));
    }
  }

  function makeFig(c: Contestant, player: boolean): HTMLElement {
    const f = document.createElement("figure");
    f.className = player ? "fig player" : "fig rival";
    f.setAttribute("data-kind", c.kind);
    f.setAttribute("data-number", String(c.number));
    const pic = document.createElement("div");
    pic.className = "pic";
    const cap = document.createElement("figcaption");
    const no = document.createElement("b");
    no.textContent = en.tag.card(c.number);
    cap.append(no, document.createTextNode(player ? `${en.tag.yours}: ${c.name}` : c.name));
    f.append(pic, cap);
    return f;
  }

  function drawFig(f: HTMLElement, c: Contestant, poseId: string, stance?: ReturnType<typeof stanceOf>): void {
    const pic = f.querySelector(".pic") as HTMLElement;
    const model = buildSkeleton(poseId, PRIDE, {
      cast: { quirks: c.quirks, number: c.number, card: c.card, prop: c.prop, kind: c.kind, variant: c.variant },
      ...(stance ? { stance: { view: "front" as const, upper: stance.upper, fore: stance.fore, legs: stance.legs } } : {}),
    });
    const label = `${en.tag.card(c.number)}, ${c.name}, the ${c.kind}.`;
    pic.innerHTML = renderSkeleton(model, label);
    if (outline && f === playerFig) pic.append(outline);
  }

  /** The body outline that fills in as joints are found: thirteen dots of the neutral stance, lit one by one (opacity only). */
  function makeOutline(): SVGElement {
    const j = neutralJoints();
    const pts = [{ x: 0.667, y: 0.12 }, ...(["sh", "el", "wr", "hip", "kn", "an"] as const).flatMap((n) => [j[n][0], j[n][1]])];
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 1.3333 1");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("data-outline", "1");
    svg.style.pointerEvents = "none";
    const lines: [number, number][] = [[1, 2], [1, 3], [3, 5], [2, 4], [4, 6], [1, 7], [2, 8], [7, 8], [7, 9], [9, 11], [8, 10], [10, 12]];
    for (const [a, b] of lines) {
      const l = document.createElementNS(ns, "line");
      l.setAttribute("x1", String(pts[a]!.x));
      l.setAttribute("y1", String(pts[a]!.y));
      l.setAttribute("x2", String(pts[b]!.x));
      l.setAttribute("y2", String(pts[b]!.y));
      l.setAttribute("stroke", "var(--bone-mute)");
      l.setAttribute("stroke-width", "0.008");
      l.setAttribute("opacity", "0.5");
      svg.append(l);
    }
    pts.forEach((p, i) => {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", String(p.x));
      c.setAttribute("cy", String(p.y));
      c.setAttribute("r", i === 0 ? "0.05" : "0.022");
      c.setAttribute("fill", "var(--bone-hot)");
      c.setAttribute("opacity", "0.12");
      c.setAttribute("data-part", String(i));
      svg.append(c);
    });
    return svg;
  }

  function lightOutline(found: boolean[]): void {
    if (!outline) return;
    outline.querySelectorAll("circle").forEach((c, i) => c.setAttribute("opacity", found[i] ? "1" : "0.12"));
  }

  function buildFigures(): void {
    const h = hall!;
    figs.replaceChildren();
    playerFig = makeFig(h.player, true);
    rivalFigs = h.rivals.map((r) => makeFig(r, false));
    figs.append(...rivalFigs, playerFig);
    outline = mode === "camera" ? makeOutline() : null;
    if (outline) {
      outline.style.cssText = "position:absolute;inset:0;width:100%;height:100%;opacity:.9";
    }
    applyLayout();
  }

  // ---- the guidance, the called pose ------------------------------------------------------------------------------------
  function setGuide(key: string, text: { athlete: string; caller: string }): void {
    if (guideShown === key) return;
    guideShown = key;
    guideAthlete.textContent = text.athlete;
    guideCaller.textContent = text.caller;
    o.announce(`${text.athlete} ${text.caller}`);
  }

  /** The called pose in very large type, with the call's number small under it ("Front double biceps! Call 1 of 3"). */
  function setCalled(name: string, small: string): void {
    const key = `${name}|${small}`;
    if (calledShown === key) return;
    calledShown = key;
    calledEl.hidden = name === "";
    const sub = document.createElement("small");
    sub.textContent = small;
    calledEl.replaceChildren(name, " ", sub);
  }

  /** Draw all five now: the player's from its joints (or the pose by itself), the rivals in the called pose. */
  function drawAll(poseId: string, t: number): void {
    if (!hall) return;
    const stance = mode === "none" ? undefined : stanceOf(joints);
    if (playerFig) drawFig(playerFig, hall.player, poseId, stance);
    rivalFigs.forEach((f, i) => drawFig(f, hall!.rivals[i]!, poseId));
    lastKey = stanceKey(poseId, stance);
    rivalKey = poseId;
    lastDrawAt = t;
  }

  const stanceKey = (poseId: string, stance?: ReturnType<typeof stanceOf>): string =>
    `${poseId}|${stance ? [...stance.upper, ...stance.fore, ...stance.legs].map((n) => Math.round(n / 2)).join(",") : "-"}`;

  /** The big score of a call, over the figures: it counts up, stays a few seconds, and fades (opacity only). */
  function showBig(call: number, total: number, pose: number | null): void {
    if (bigTimer) clearTimeout(bigTimer);
    $("bigScoreLabel").textContent = en.tag.bigScore(call);
    $("bigScorePose").textContent = pose === null ? "" : en.tag.bigPose(pose, mode === "camera" && !scoreLegs);
    const num = $("bigScoreNum");
    bigScore.hidden = false;
    bigScore.style.opacity = "1";
    if (total === 0) num.textContent = "0";
    else o.plate.tween(900, (k) => (num.textContent = String(Math.round(total * k))));
    bigTimer = setTimeout(() => {
      bigScore.style.opacity = "0";
      bigTimer = setTimeout(() => (bigScore.hidden = true), 400);
    }, 3200);
  }

  // ---- the crowd -----------------------------------------------------------------------------------------------------------
  function applyCrowd(look: CrowdLook, k: number): void {
    const skulls = [...document.querySelectorAll<SVGElement>("#stand svg")];
    skulls.forEach((s, i) => {
      const jaw = s.querySelector(".mj") as SVGElement | null;
      if (jaw) jaw.style.transform = look.jaws > 0 ? `translateY(${(3 * look.jaws).toFixed(2)}px)` : "";
      const turned = look.turned && i === 0;
      const shake = look.rattle > 0 ? Math.sin((k * 40 + i) * 2) * 1.6 * look.rattle : 0;
      s.style.transform = turned ? "scaleX(0.2)" : shake === 0 ? "" : `translateX(${shake.toFixed(2)}px)`;
      s.style.opacity = turned ? "0.6" : "";
    });
  }

  /** The crowd reacts for about 1.2 s; the score appears after (requirements 22.11). With reduced motion it is a steady form. */
  function react(band: Band): Promise<void> {
    crowdLine.textContent = en.tag.crowd[band] ?? "";
    o.announce(en.tag.crowd[band] ?? "");
    if (band === "applaud") {
      o.sound.clack();
      setTimeout(() => o.sound.clack(), 140);
      setTimeout(() => o.sound.clack(), 280);
    } else if (band === "laugh") {
      o.sound.clack();
    }
    return new Promise<void>((resolve) => {
      if (o.reduced()) {
        applyCrowd(crowdAt(band, CROWD_MS / 2, true), 0);
        setTimeout(() => {
          applyCrowd(crowdAt(band, CROWD_MS, true), 1);
          resolve();
        }, CROWD_MS);
        return;
      }
      let done = false;
      o.plate.tween(CROWD_MS, (k) => {
        if (done) return;
        applyCrowd(crowdAt(band, k * CROWD_MS, false), k);
        if (k >= 1) {
          done = true;
          resolve();
        }
      });
    });
  }

  // ---- landmarks, joints, pose scores ----------------------------------------------------------------------------------
  function landmarksAt(t: number): unknown {
    if (mode === "camera") return cam ? cam.latest() : null;
    if (mode !== "sim") return null;
    const step = plan ? stepAt(plan, t) : null;
    const call = plan && step && step.kind === "call" ? plan.calls[step.index]! : null;
    const id = call && inWindow(call, t) ? call.pose : REST;
    const key = `${id}|${o.acc}`;
    let lm = landmarkCache.get(key);
    if (!lm) {
      lm = simulatedLandmarks(id, o.acc);
      landmarkCache.set(key, lm);
    }
    return lm;
  }

  function sampleOnce(t: number): void {
    const lm = landmarksAt(t);
    if (mode === "none") return;
    const fig = figureFromLandmarks(lm, joints);
    joints = smoothJoints(joints, fig.joints, mode === "sim" ? 1 : 0.5);
    seen = fig.seen;
    if (phase === "lead") lightOutline(seen);
    if (!plan) return;
    const step = stepAt(plan, t);
    if (step.kind !== "call") return;
    const call = plan.calls[step.index]!;
    if (!inWindow(call, t)) return;
    const list = samples[step.index]!;
    list.push({ t, score: poseScore(anglesFromLandmarks(lm), TARGETS[call.pose], scoreLegs ? KEYS : UPPER_KEYS) });
    if (list.length > MAX_SAMPLES) list.splice(0, list.length - MAX_SAMPLES);
  }

  /** The pose score of a call so far: the best sustained match inside its window. `null` when nothing scores the athlete. */
  const poseOf = (i: number): number | null => (mode === "none" ? null : bestSustained(samples[i] ?? []));

  // ---- the camera's line on the plate ---------------------------------------------------------------------------------------
  /** One line of the camera's story on the plate: a count, or a joke with its plain words, and (when something is wrong) the way out. */
  function setCameraLine(content: string | { joke: string; plain: string }, offerWayOut: boolean): void {
    const key = typeof content === "string" ? content : `${content.joke}|${content.plain}`;
    cameraBox.hidden = false;
    if (foundShown !== key) {
      foundShown = key;
      cameraLine.hidden = false;
      if (typeof content === "string") cameraLine.textContent = content;
      else {
        const joke = document.createElement("span");
        joke.className = "joke";
        joke.textContent = content.joke;
        const plain = document.createElement("span");
        plain.className = "plain";
        plain.textContent = content.plain;
        cameraLine.replaceChildren(joke, plain);
        o.announce(`${content.joke} ${content.plain}`);
      }
    }
    cameraAbandon.hidden = !offerWayOut;
    cameraAbandon.textContent = en.tag.cameraSkip;
  }

  function hideCameraLine(): void {
    foundShown = "";
    cameraBox.hidden = true;
    cameraLine.hidden = true;
    cameraLine.textContent = "";
    cameraAbandon.hidden = true;
  }

  /**
   * While the athlete steps into the picture: the count of joints found, the outline filling in (in `sampleOnce`), and the way out. The
   * round is planned when most of the body is found for a second, or after 20 s if anybody is found at all. With nobody found for 10 s the
   * monster says so and "Play without the camera" is offered right there; the count comes back as soon as somebody is.
   */
  function leadCamera(t: number): void {
    if (camState === "loading" || camState === "failed" || camState === "off") return;
    // seen is [head, shoulders, elbows, wrists, hips (8 of them: the upper body), knees, ankles (4: the legs)]
    const n = seen.slice(1).filter(Boolean).length;
    const upper = seen.slice(1, 9).filter(Boolean).length;
    const out = leadStep({ leadAt, noneSince, enoughSince, upperSince }, n, t, upper);
    noneSince = out.state.noneSince;
    enoughSince = out.state.enoughSince;
    upperSince = out.state.upperSince;
    if (out.say === "none") setCameraLine(en.tag.cameraNone, true);
    else setCameraLine(out.legsNote ? `${en.tag.found(n, JOINTS)}. ${en.tag.legsNote}` : en.tag.found(n, JOINTS), false);
    if (out.start) {
      plan = roundPlan(o.arena, t + LEAD_MS / 2);
      scoreLegs = out.scoreLegs;
      hideCameraLine();
      // the upper body is followed and scored, the legs are not: said on the plate, once, and again in the placing
      if (!scoreLegs) crowdLine.textContent = en.tag.legsNote;
    }
  }

  // ---- the frame ---------------------------------------------------------------------------------------------------------------
  function frame(): void {
    if (phase === "off" || phase === "choose") return;
    const t = o.now();

    if (phase === "lead" && mode === "camera" && plan === null) leadCamera(t);

    const step = plan ? stepAt(plan, t) : { kind: "before" as const };
    // the words about a camera that did not work give the row back to the called pose when the first call is made
    if (camState === "failed" && step.kind !== "before") {
      camState = "off";
      hideCameraLine();
    }
    if (phase === "lead" && step.kind === "call") {
      phase = "round";
      // the athlete is found (or the time was up): the outline has done its work
      outline?.remove();
      outline = null;
    }
    if (t - lastSampleAt >= SAMPLE_MS) {
      lastSampleAt = t;
      sampleOnce(t);
    }

    // guidance and the called pose
    const key = guideKey(step);
    const text = key === "before" && mode !== "camera" ? en.tag.guide.beforePlain! : en.tag.guide[key]!;
    setGuide(`${key}|${mode}`, text);
    const idx = step.kind === "call" ? step.index : plan === null ? -1 : step.kind === "placing" ? CALL_COUNT - 1 : -1;
    if (step.kind === "call") {
      const call = plan!.calls[step.index]!;
      const name = POSES.find((p) => p.id === call.pose)?.name ?? call.pose;
      setCalled(en.tag.called(name), en.tag.callNo(step.index + 1, CALL_COUNT));
    } else setCalled("", "");

    // a call that is over and had no shout is said once: no call came in time, 0
    if (plan && step.kind !== "before" && inflight === 0) {
      const upTo = step.kind === "call" ? step.index : CALL_COUNT;
      for (let i = 0; i < upTo; i++) {
        if (!callTaken[i] && !missedSaid[i]) {
          missedSaid[i] = true;
          crowdLine.textContent = en.tag.missed(i + 1);
        }
      }
    }

    // the figures: the rivals strike the called pose; the player's follows the athlete (or strikes it by itself)
    const poseId = plan && idx >= 0 ? plan.calls[idx]!.pose : (plan?.calls[0]?.pose ?? "front-double-biceps");
    if (hall && t - lastDrawAt >= DRAW_MS) {
      const stance = mode === "none" ? undefined : stanceOf(joints);
      const k = stanceKey(poseId, stance);
      if (k !== lastKey && playerFig) {
        lastKey = k;
        lastDrawAt = t;
        drawFig(playerFig, hall.player, poseId, stance);
      }
      if (rivalKey !== poseId) {
        rivalKey = poseId;
        rivalFigs.forEach((f, i) => drawFig(f, hall!.rivals[i]!, poseId));
      }
    }

    // after the last call: the placing, once the last shout is in (or after a few seconds)
    if (phase === "round" && step.kind === "placing" && plan && (inflight === 0 || t > plan.endMs + 6000)) openPlacing();
  }

  // ---- the placing ----------------------------------------------------------------------------------------------------------------
  function openPlacing(): void {
    if (!hall || !plan) return;
    phase = "placing";
    for (let i = 0; i < CALL_COUNT; i++) poseScores[i] = poseOf(i);
    const poseList = mode === "none" ? [] : poseScores;
    const total = playerTotal(poseList, callScores);
    const max = mode === "none" ? MAX_TOTAL / 2 : MAX_TOTAL;
    const me: Entry = { name: hall.player.name, number: hall.player.number, kind: hall.player.kind, total, real: true };
    const rivals: Entry[] = hall.rivals.map((r) => ({ name: r.name, number: r.number, kind: r.kind, total: stagedTotal(o.arena, plan!.startMs, r.number, max), real: false }));
    const placed = placeFive(me, rivals);
    const mine = placed.find((p) => p.real)!;

    $("placingTitle").textContent = en.tag.placingTitle;
    const list = $("places");
    list.replaceChildren();
    for (const p of placed) {
      const li = document.createElement("li");
      li.setAttribute("data-real", String(p.real));
      li.setAttribute("data-place", String(p.place));
      if (p.real) li.className = "you";
      const a = document.createElement("span");
      a.textContent = en.tag.place(p.place);
      const no = document.createElement("span");
      no.className = "no";
      no.textContent = en.tag.card(p.number);
      const nm = document.createElement("span");
      nm.className = "nm";
      nm.textContent = p.real ? `${en.tag.yours}: ${p.name}` : p.name;
      const tt = document.createElement("span");
      tt.className = "tt";
      tt.textContent = String(p.total);
      li.append(a, no, nm, tt);
      list.append(li);
    }
    const poseSum = mode === "none" ? null : poseList.reduce<number>((s, v) => s + (typeof v === "number" ? v : 0), 0);
    const callSum = callScores.reduce((s, v) => s + v, 0);
    $("placingSum").textContent = en.tag.totalLine(poseSum, callSum, total);
    $("placingSum").setAttribute("data-total", String(total));
    $("placingBig").textContent = en.tag.placingBig(mine.place, total);
    // a pose score from the upper body alone is allowed, and labelled
    const note = $("poseNote");
    note.hidden = !(mode === "camera" && !scoreLegs);
    note.textContent = note.hidden ? "" : en.tag.upperOnly;
    $("placingBias").textContent = en.tag.bias[Math.min(4, Math.max(0, mine.place - 1))]!;
    $("rivalsLabel").textContent = mode === "none" ? `${en.tag.rivalsLabel} ${en.tag.noPose}` : en.tag.rivalsLabel;
    placing.hidden = false;
    fitPlacing();
    setGuide("placing", en.tag.guide.placing!);
    o.announce(`${en.tag.placingTitle}. ${en.tag.place(mine.place)}. ${$("placingSum").textContent} ${$("placingBias").textContent}`);
    ($("placingAgain") as HTMLButtonElement).focus();
  }

  // ---- opening, choosing, leaving -------------------------------------------------------------------------------------------
  function resetRound(): void {
    plan = null;
    poseScores = [null, null, null];
    callScores = [0, 0, 0];
    callTaken = [false, false, false];
    missedSaid = [false, false, false];
    samples = [[], [], []];
    inflight = 0;
    joints = neutralJoints();
    seen = [];
    lastKey = "";
    rivalKey = "";
    guideShown = "";
    calledShown = "";
    enoughSince = null;
    lastSampleAt = -1e9;
    lastDrawAt = -1e9;
  }

  function open(): void {
    session += 1;
    stopCamera();
    camState = "off";
    hideCameraLine();
    bigScore.hidden = true;
    resetRound();
    phase = "choose";
    placing.hidden = true;
    choose.hidden = false;
    $("cameraRow").hidden = true;
    $("kindRow").hidden = false;
    $("chooseNote").textContent = o.simposeRefused ? en.tag.simRefused : o.simpose ? en.tag.simulated : "";
    button.textContent = en.tag.leave;
    o.onActive(true);
    ($("kindRow").querySelector("button") as HTMLButtonElement | null)?.focus();
  }

  /** Leave the show: the camera's tracks and the model are released first, then everything of the show is put away. */
  function leave(): void {
    session += 1;
    stopCamera();
    camState = "off";
    hideCameraLine();
    if (bigTimer) clearTimeout(bigTimer);
    bigScore.hidden = true;
    phase = "off";
    choose.hidden = true;
    placing.hidden = true;
    show.hidden = true;
    guide.hidden = true;
    calledEl.hidden = true;
    stage.classList.remove("show");
    crowdLine.textContent = "";
    applyCrowd({ jaws: 0, rattle: 0, turned: false, done: true }, 1);
    button.textContent = en.tag.start;
    o.onActive(false);
  }

  function stopCamera(): void {
    if (cam) cam.stop();
    cam = null;
  }

  function begin(m: Mode): void {
    session += 1;
    mode = m;
    camState = "off";
    hideCameraLine();
    const t = o.now();
    set = setIndexAt(t);
    hall = hallOf(o.arena, o.me, kind, set);
    resetRound();
    choose.hidden = true;
    placing.hidden = true;
    show.hidden = false;
    guide.hidden = false;
    stage.classList.add("show");
    leadAt = t;
    scoreLegs = true;
    upperSince = null;
    // a simulated athlete and a monster that poses by itself need no time to find: the round starts after a short lead
    if (m !== "camera") plan = roundPlan(o.arena, t + LEAD_MS);
    phase = "lead";
    buildFigures();
    // the two lines are on the plate from the first moment, not from the first frame
    setGuide(`before|${m}`, m === "camera" ? en.tag.guide["before"]! : en.tag.guide["beforePlain"]!);
    // from the first moment the plate shows the five: the player's monster in a neutral stance (or striking the pose by itself)
    drawAll(plan?.calls[0]?.pose ?? "front-double-biceps", t);
    if (m === "none") crowdLine.textContent = en.tag.noPose;
    else if (m === "sim") crowdLine.textContent = en.tag.simulated;
    else crowdLine.textContent = "";
    o.plate.touch();
  }

  /** The camera's name for what went wrong, for the monster's joke (`en.tag.cameraTrouble`). */
  const troubleCode = (error: unknown): string => (error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "model");

  /**
   * The show starts at once, with the five on the plate and the body outline: loading the model and asking for the camera happen
   * behind it, and the plate says which (a loading line, then the count of joints found). If the camera fails the plate says so with the
   * monster's joke and its plain words, and "Play without the camera" is right there.
   */
  async function useCamera(): Promise<void> {
    begin("camera");
    camState = "loading";
    setCameraLine(en.tag.cameraLoading, false);
    const mine = session;
    try {
      const c = await openCamera();
      // the show was left, or the way out was taken, while the model loaded: let the camera go at once
      if (mine !== session || mode !== "camera" || phase === "off") {
        c.stop();
        return;
      }
      cam = c;
      camState = "searching";
      leadAt = o.now();
      noneSince = null;
      enoughSince = null;
      upperSince = null;
      foundShown = "";
      setCameraLine(en.tag.found(0, JOINTS), false);
    } catch (error) {
      if (mine !== session) return;
      // The camera is refused, missing, or the model did not load (requirements 22.24): the plate says so with the monster's joke and its
      // plain words, and the SHOW GOES ON without the camera at once: the five stay, the monster strikes the poses itself, only the calls
      // count. The words stay on the plate through a longer lead, so that they can be read; no button is needed, the game is already going.
      camState = "failed";
      mode = "none";
      stopCamera();
      outline?.remove();
      outline = null;
      const now = o.now();
      plan = roundPlan(o.arena, now + FAILED_LEAD_MS);
      scoreLegs = true;
      lastKey = "";
      drawAll(plan.calls[0]!.pose, now);
      crowdLine.textContent = en.tag.noPose;
      setCameraLine(en.tag.cameraTrouble[troubleCode(error)] ?? en.tag.cameraTrouble["model"]!, false);
    }
  }

  /** "Play without the camera", from the plate: the camera is released, and the monster strikes each pose by itself; only the calls are scored. */
  function playWithoutCamera(): void {
    session += 1;
    stopCamera();
    camState = "off";
    mode = "none";
    hideCameraLine();
    outline?.remove();
    outline = null;
    if (phase === "lead" && plan === null) plan = roundPlan(o.arena, o.now() + LEAD_MS);
    crowdLine.textContent = en.tag.noPose;
    lastKey = "";
    drawAll(plan?.calls[0]?.pose ?? "front-double-biceps", o.now());
  }

  function pickKind(k: Kind): void {
    kind = k;
    $("kindRow").hidden = true;
    if (cameraOffered(o.cameraAllowed(), o.simpose)) {
      $("cameraRow").hidden = false;
      $("cameraPick").textContent = en.tag.cameraPick;
      ($("cameraUse") as HTMLButtonElement).textContent = en.tag.camera.use;
      ($("cameraSkip") as HTMLButtonElement).textContent = en.tag.camera.skip;
      ($("cameraUse") as HTMLButtonElement).focus();
    } else {
      begin(o.simpose ? "sim" : "none");
    }
  }

  // ---- wiring ----------------------------------------------------------------------------------------------------------------
  $("chooseTitle").textContent = en.tag.chooseTitle;
  $("chooseBack").textContent = en.tag.leave;
  $("placingAgain").textContent = en.tag.again;
  $("placingLeave").textContent = en.tag.leave;
  button.textContent = en.tag.start;
  $("kindRow").replaceChildren(
    ...KINDS.map((k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-kind", k);
      b.textContent = en.tag.kinds[k] ?? k;
      b.addEventListener("click", () => pickKind(k));
      return b;
    }),
  );
  button.addEventListener("click", () => (active() ? leave() : open()));
  $("chooseBack").addEventListener("click", leave);
  $("placingLeave").addEventListener("click", leave);
  $("placingAgain").addEventListener("click", () => {
    placing.hidden = true;
    show.hidden = true;
    stage.classList.remove("show");
    guide.hidden = true;
    calledEl.hidden = true;
    open();
  });
  $("cameraUse").addEventListener("click", () => void useCamera());
  $("cameraSkip").addEventListener("click", () => begin("none"));
  cameraAbandon.addEventListener("click", playWithoutCamera);
  window.addEventListener("resize", applyLayout);
  // the layout is made again whenever the plate changes size, whatever the reason (a resize, a turn of the phone, a test's emulated window)
  if (typeof ResizeObserver === "function") new ResizeObserver(() => applyLayout()).observe(figs);
  o.plate.onFrame(frame);
  // the camera runs only while the page is seen: hidden or left, the tracks stop and the show ends (requirements 22.21, 22.31)
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (cam || camState !== "off")) leave();
  });
  window.addEventListener("pagehide", stopCamera);

  // ---- what main.ts needs --------------------------------------------------------------------------------------------------------
  return {
    active,
    /** Called when the caller sends a shout. `null` outside a call: the shout is judged as in plain Bone Classic. */
    beforeShout(): Pending | null {
      if (phase !== "round" || !plan || !hall) return null;
      const index = callAt(plan, o.now());
      if (index === null) return null;
      inflight += 1;
      const pose = poseOf(index);
      return {
        index,
        body: { tag: { kind, set, pose: plan.calls[index]!.pose }, ...(pose === null ? {} : { pose }), ...(mode === "sim" ? { simpose: true as const } : {}) },
      };
    },
    /**
     * The answer is in (or failed: `outcome` is null). The crowd reacts first; the caller then shows the number. The first shout of a
     * call is its call score: 0 for a moderated shout, silence, or words that were not a call.
     */
    async afterShout(pending: Pending, outcome: ShoutOutcome | null): Promise<void> {
      try {
        if (!outcome) return;
        const silent = outcome.moderated || outcome.empty || outcome.entered === false;
        await react(crowdBand(outcome.parts, silent));
        if (!callTaken[pending.index]) {
          callTaken[pending.index] = true;
          callScores[pending.index] = silent ? 0 : outcome.total;
          const pose = poseOf(pending.index);
          crowdLine.textContent = en.tag.scoreLine(pending.index + 1, pose, callScores[pending.index]!);
          // the score of the call in very large type, for the athlete two or three metres from the phone
          showBig(pending.index + 1, callScores[pending.index]!, pose);
        }
      } finally {
        inflight = Math.max(0, inflight - 1);
      }
    },
  };
}

export type Tag = ReturnType<typeof createTag>;
