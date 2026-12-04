/**
 * The plate: everything that moves on the X-ray stage, in ONE requestAnimationFrame loop (requirements 18).
 * The decisions are pure (shared/haunt.ts, shared/xylophone.ts); this file reads them and writes transforms and opacity only.
 * Nothing runs while the tab is hidden. With reduced motion every effect takes its still form from the pure functions.
 */
import { en } from "../copy/en.ts";
import {
  SNAP_MS, TREMBLE_MS, TURN_MS, beltFx, darkness, engraving, exampleIndex, fuseLeft, gazeFor, loudLook, moodAt, poseClock, prideOf, prideStep,
  rattleOffset, snapOffset, trembleX, type Gaze, type StageEvent,
} from "../shared/haunt.ts";
import { altText as altTextOf } from "../shared/alt.ts";
import { contestantAt, smugFor, type Contestant } from "../shared/contestant.ts";
import { callAt, dropAt, entranceAt, entranceSince, glanceAt, glintAt, ribPopAt, swayAt, tuftAt } from "../shared/entrance.ts";
import { POSES, poseAt, setIndexAt } from "../shared/poses.ts";
import type { Parts } from "../shared/score.ts";
import { SPEECH_LEVEL, cupDue, fingersFor, gestureAt, nudgeKind, secretTap } from "../shared/mischief.ts";
import { SECRET_BARS, STEP_MS, freqOf, litSteps, stepsFor, type Step } from "../shared/xylophone.ts";
import { STANCES, buildSkeleton, renderSkeleton, type Gesture, type SkeletonModel } from "./skeleton.ts";
import type { Sound } from "./sound.ts";

export interface BeltInfo {
  name: string;
  score: number;
  version: number;
}
export interface PlateOptions {
  /** Server time in milliseconds. */
  now(): number;
  sound: Sound;
  reduced(): boolean;
  /** Say it in words (an aria-live region). */
  announce(text: string): void;
  /** Words for what the skeleton is doing (a line on the plate); `null` clears it. */
  say(text: string | null): void;
  /** The arena whose contestants are on stage (the contestant is made from it and the clock). */
  arena: string;
  /** Say the entry aloud (speech synthesis; may do nothing). */
  speak(text: string): void;
  /** Stop speaking. */
  hush(): void;
}
export interface Plate {
  start(): void;
  setBelt(belt: BeltInfo): void;
  setMic(state: "free" | "held" | "delivered", holderIsMe: boolean): void;
  /** The participant pressed the button and the skull should look at them. */
  setListening(on: boolean): void;
  /** The participant's own hold began and will end `leftMs` from now. */
  holdStart(leftMs: number): void;
  /** The hold ended before the clock did (the "Done" button): no dark beat. */
  holdEnd(early: boolean): void;
  /** Someone else's hold, as polled: the fuse burns for the watcher too. `null` for none. */
  watchFuse(leftMs: number | null): void;
  /** The live RMS level of the microphone, 0 to 1. */
  setLevel(level: number): void;
  /** A score arrived: climb the ribs. */
  score(parts: Parts, total: number): void;
  /** The shout did not move the belt. */
  kept(beltScore: number): void;
  /** The shout was refused or not shown. */
  refuse(): void;
  setAudience(shown: number, cheers: number): void;
  /** The participant's own cheer: the first skull clacks. */
  myCheer(): void;
  /** The visitor did something (a tap, a key, the pointer moved): the skeleton stops nudging. */
  touch(): void;
  /** The visitor pressed "Take the mic" for the first time. */
  setPressed(): void;
  /** How many wait for the microphone. */
  setQueue(waiting: number): void;
  /** Run `fn(k)` with k from 0 to 1 over `ms`, in the one loop. */
  tween(ms: number, fn: (k: number) => void): void;
  /** Run `fn(ts)` on every frame of the one loop (the tag team's show; nothing runs while the tab is hidden). */
  onFrame(fn: (ts: number) => void): void;
}

const $ = (id: string): HTMLElement => document.getElementById(id)!;

/** The middle of the shapes of one quirk, or null when none is drawn. */
function centreOf(m: SkeletonModel, q: string): { x: number; y: number } | null {
  const pts: [number, number][] = [];
  for (const l of m.lines) if (l.q === q) pts.push([l.x1, l.y1], [l.x2, l.y2]);
  for (const c of m.circles) if (c.q === q) pts.push([c.cx, c.cy]);
  for (const e of m.ellipses) if (e.q === q) pts.push([e.cx, e.cy]);
  for (const s of m.paths) if (s.q === q) for (const g of s.segs) if (g[0] !== "Z") pts.push([g[g.length - 2] as number, g[g.length - 1] as number]);
  if (pts.length === 0) return null;
  return { x: pts.reduce((a, p) => a + p[0], 0) / pts.length, y: pts.reduce((a, p) => a + p[1], 0) / pts.length };
}

const SKULL = `<svg viewBox="0 0 20 24" aria-hidden="true" fill="none" stroke="var(--bone)" stroke-width="1.3" stroke-linecap="round"><ellipse cx="10" cy="9" rx="7" ry="7.5" fill="var(--bone-tint)"/><circle cx="7.3" cy="9" r="1.9" fill="var(--void)"/><circle cx="12.7" cy="9" r="1.9" fill="var(--void)"/><path d="M10 12 L9 14 L11 14Z" fill="var(--void)"/><g class="mj"><path d="M5.5 15 Q5.5 21 10 21 Q14.5 21 14.5 15" fill="var(--plate)"/><path d="M8 15 V17 M10 15 V17 M12 15 V17"/></g></svg>`;

interface Refs {
  svg: SVGSVGElement;
  fig: Element | null;
  torso: Element | null;
  arms: Element | null;
  head: Element | null;
  jaw: Element | null;
  belt: Element | null;
  text: Element | null;
}

export function createPlate(o: PlateOptions): Plate {
  const host = $("skeleton");
  const poseEl = $("poseName");
  const stage = $("stage");
  const bloom = $("bloom");
  const flash = $("flash");
  const dark = $("dark");
  const after = $("afterimage");
  const fuseBar = $("fuseBar");
  const fuseSpark = $("fuseSpark");
  const exampleEl = $("howtoExample");
  const stand = $("stand");
  const cardEl = $("card");
  const cardNumber = $("cardNumber");
  const cardName = $("cardName");
  const cardDeath = $("cardDeath");
  const smugEl = $("smug");
  const callEl = $("call");
  const entryEl = $("entry");

  // the contestant on stage, and the entrance (requirements 19)
  let who: Contestant | null = null;
  let shownAt: number | null = null;
  let skippedAt: number | null = null;
  let spokeKey = -1;
  let drawnSmug = "";
  let drawnCall = "";
  let fxList: { el: Element; kind: string; i: number; p: number[] }[] = [];

  let raf = 0;
  let width = 0;
  let lastIndex = -1;
  let refs: Refs | null = null;
  let modelKey = "";
  let model: SkeletonModel | null = null;
  let cache: Record<string, string> = {};

  // what the game tells the plate
  let latest: BeltInfo | null = null;
  let beltShown: BeltInfo | null = null;
  let pending: { at: number; old: BeltInfo } | null = null;
  let fxAt = -1;
  let fxOld: BeltInfo | null = null;
  let event: StageEvent | null = null;
  let scoreEnd = 0;
  let micState: "free" | "held" | "delivered" = "free";
  let holderIsMe = false;
  let listening = false;
  let level = 0;
  let smooth = 0;
  let mineEnd: number | null = null;
  let watchEnd: number | null = null;
  let darkAt = -1e9;
  let xylo: { at: number; steps: Step[]; played: number } | null = null;
  let litKey = "";

  // the head's turn and the jaw
  let gazeTarget: Gaze = "pose";
  let gazeCur: Gaze = "pose";
  let turnAt = -1;
  let jawOpen = 0;

  // the skeleton's mischief
  let idleSince = performance.now();
  let pressed = false;
  let nudgeAt = -1;
  let nudges = 0;
  let lastNudgeEnd = -1;
  let nudgeSaid = false;
  let queue = 0;
  let silentSince = performance.now();
  let cupSaid = false;
  let lastGesture = "";
  let gestureSnapAt = -1e9;
  let taps: number[] = [];
  let secret: { at: number; played: number } | null = null;

  const tweens: { start: number; ms: number; fn: (k: number) => void }[] = [];
  const frameHooks: ((ts: number) => void)[] = [];
  let shown = -1;
  let cheers = -1;
  let cursor = 0;

  const reduced = (): boolean => o.reduced();
  const put = (key: string, el: Element | null, attr: string, value: string): void => {
    if (!el || cache[key] === value) return;
    cache[key] = value;
    if (value === "") el.removeAttribute(attr);
    else el.setAttribute(attr, value);
  };
  const style = (el: HTMLElement, key: string, prop: "opacity" | "transform", value: string): void => {
    if (cache[key] === value) return;
    cache[key] = value;
    el.style[prop] = value;
  };

  function applyLit(): void {
    if (!refs) return;
    const lit = new Set(litKey === "" ? [] : litKey.split(",").map(Number));
    for (const el of refs.svg.querySelectorAll(".glow")) el.classList.toggle("lit", lit.has(Number(el.getAttribute("data-bar"))));
  }

  function mount(m: SkeletonModel, label: string): void {
    model = m;
    host.innerHTML = renderSkeleton(m, label);
    const svg = host.querySelector("svg") as SVGSVGElement;
    const g = (n: string): Element | null => svg.querySelector(`[data-g="${n}"]`);
    refs = { svg, fig: g("fig"), torso: g("torso"), arms: g("arms"), head: g("head"), jaw: g("jaw"), belt: g("belt"), text: svg.querySelector("[data-engrave]") };
    refs.text!.textContent = engraving(beltShown?.name ?? "", beltShown?.score ?? 0);
    cache = {};
    applyLit();
    // the props and acts that move: found again after every redraw
    fxList = [...svg.querySelectorAll("[data-fx]")].map((el) => {
      const [kind, idx] = (el.getAttribute("data-fx") ?? "").split(":");
      return { el, kind: kind ?? "", i: Number(idx ?? 0) || 0, p: (el.getAttribute("data-p") ?? "").split(" ").filter((s) => s !== "").map(Number) };
    });
  }

  /** The card, the entry words and an announcement for a new contestant. */
  function showWho(c: Contestant): void {
    host.setAttribute("data-kind", c.kind);
    cardNumber.textContent = en.card.no(c.number);
    cardName.textContent = c.name;
    cardDeath.textContent = c.death;
    entryEl.textContent = en.entry.line(c.number);
    o.announce(en.entry.announce(c.number, c.name, c.death));
  }

  /** Everything the picture says, in words (requirements 19.6, 19.9, 19.10, 19.16). */
  function altText(c: Contestant, poseId: string, poseName: string, smug: string, red: boolean): string {
    return altTextOf(c, poseId, poseName, smug, red, STANCES[poseId]?.view === "side");
  }

  /** The word for the contestant on stage in the plate's own lines ("The mummy turns its back."). */
  const noun = (): string => who?.kind ?? "skeleton";

  /** A tap on the stage, or taking the microphone, ends the entrance. */
  function skip(): void {
    skippedAt = o.now();
    o.hush();
  }

  /** The how-to example is one of the three of the kind on stage (requirements 22.1); it is written again when the contestant changes. */
  function showExample(poseIndex: number): void {
    const list = en.howto.examplesFor(who?.kind);
    exampleEl.textContent = en.howto.quote(list[exampleIndex(poseIndex, list.length)]!);
  }

  function newPose(index: number, red: boolean): void {
    const first = lastIndex < 0;
    lastIndex = index;
    const p = POSES[index]!;
    poseEl.textContent = en.pose(p.name);
    showExample(index);
    if (first) return;
    o.sound.click();
    if (!red && typeof poseEl.animate === "function") poseEl.animate([{ transform: "rotate(-1.2deg) scale(1.35)", opacity: 0 }, { transform: "rotate(-1.2deg) scale(1)", opacity: 1 }], { duration: 280, easing: "ease-out" });
  }

  function headScale(ts: number, red: boolean): number {
    if (red) {
      gazeCur = gazeTarget;
      turnAt = -1;
      return 1;
    }
    if (gazeCur !== gazeTarget && turnAt < 0) turnAt = ts;
    if (turnAt < 0) return 1;
    const k = (ts - turnAt) / TURN_MS;
    if (k >= 0.5) gazeCur = gazeTarget;
    if (k >= 1) {
      turnAt = -1;
      return 1;
    }
    return Math.max(0.12, Math.abs(1 - 2 * k));
  }

  function frame(ts: number): void {
    raf = 0;
    if (document.hidden) return;
    const red = reduced();
    const t = o.now();
    const clock = poseClock(t);
    if (clock.index !== lastIndex) newPose(clock.index, red);

    // the contestant of this set (the same for everyone: a function of the arena and the clock), and the entrance
    if (!who || who.set !== setIndexAt(t)) {
      who = contestantAt(o.arena, t);
      showWho(who);
      if (lastIndex >= 0) showExample(lastIndex);
      modelKey = "";
    }
    if (shownAt === null) shownAt = t;
    const since = entranceSince(t, shownAt, skippedAt);
    const ent = entranceAt(since, red);
    const startKey = since === null ? -1 : Math.round(t - since);
    if (startKey !== spokeKey) {
      spokeKey = startKey;
      if (since !== null) o.speak(en.entry.say(who.number, who.name));
    }

    // the belt move waits for the xylophone to finish, then the shown belt changes
    if (pending && ts >= pending.at) {
      fxOld = pending.old;
      fxAt = pending.at;
      after.textContent = `${fxOld.name} ${Math.round(fxOld.score)}`;
      beltShown = latest;
      event = { kind: "took", at: fxAt };
      pending = null;
      modelKey = "";
    }
    const mood = moodAt(ts, event);
    const scale = headScale(ts, red);
    const pride = prideStep(prideOf(beltShown?.score ?? 0));

    // mischief: only when the skeleton is calm (not snapping, trembling, turning, in a mood, or listening to me)
    const holding = mineEnd !== null && listening;
    const busy = clock.phase !== "hold" || mood !== "pose" || gazeCur !== gazeTarget || turnAt >= 0 || listening;
    if (nudgeAt >= 0 && !gestureAt(ts - nudgeAt).active) {
      nudgeAt = -1;
      lastNudgeEnd = ts;
      o.say(null);
    }
    if (nudgeAt < 0 && !nudgeSaid) {
      const kind = nudgeKind({ idleMs: ts - idleSince, micFree: micState === "free", pressed, reduced: red, sinceLastMs: lastNudgeEnd < 0 ? Number.POSITIVE_INFINITY : ts - lastNudgeEnd, nudges, busy });
      if (kind === "gesture") {
        nudgeAt = ts;
        nudges++;
        o.say(en.mischief.nudge);
        o.announce(en.mischief.nudge);
      } else if (kind === "text") {
        nudges++;
        lastNudgeEnd = ts;
        nudgeSaid = true;
        o.say(en.mischief.nudge);
        o.announce(en.mischief.nudge);
      }
    }
    const nudge = gestureAt(nudgeAt < 0 ? -1 : ts - nudgeAt);
    const cup = cupDue(ts - silentSince, holding, red);
    if (cup !== cupSaid) {
      cupSaid = cup;
      o.say(cup ? en.mischief.listenOf(noun()) : null);
      if (cup) o.announce(en.mischief.listenOf(noun()));
    }
    const fingersUp = fingersFor(queue, red);
    let gesture: Gesture | undefined;
    let eyes = 0;
    let fingers: number | undefined;
    const calm = clock.phase === "hold" && mood === "pose" && gazeCur === gazeTarget && turnAt < 0;
    if (calm || (nudge.active && mood === "pose" && clock.phase === "hold")) {
      if (cup) gesture = "listen";
      else if (nudge.active) {
        eyes = nudge.look;
        if (nudge.point > 0.5) {
          gesture = "point";
          fingers = 1;
        }
      } else if (fingersUp > 0 && !listening) {
        gesture = "count";
        fingers = fingersUp;
      }
    }
    if ((gesture ?? "") !== lastGesture) {
      lastGesture = gesture ?? "";
      gestureSnapAt = ts;
    }

    // when the visitor is idle and the skeleton is calm, it may glance at one of its own quirks (requirements 19.31)
    let peek: { x: number; y: number } | undefined;
    const glance = glanceAt(ts - idleSince, who.quirks.length, red);
    if (glance.active && calm && !nudge.active && !cup && !listening && nudgeAt < 0 && !ent.active && model) {
      const at = centreOf(model, who.quirks[glance.index] ?? "");
      if (at) {
        const sx = Math.abs(at.x - model.head.x) < 10 ? 0 : Math.sign(at.x - model.head.x);
        const sy = Math.abs(at.y - model.head.y) < 10 ? 0 : Math.sign(at.y - model.head.y);
        if (sx !== 0 || sy !== 0) peek = { x: sx, y: sy };
      }
    }
    const key = `${poseAt(t).pose.id}|${pride}|${mood}|${gazeCur}|${beltShown?.name ?? ""}|${beltShown?.score ?? 0}|${gesture ?? ""}|${fingers ?? ""}|${Math.round(eyes * 4)}|${who.set}|${red ? 1 : 0}|${peek?.x ?? 0},${peek?.y ?? 0}`;
    const smug = smugFor(who, poseAt(t).pose.id);
    if (key !== modelKey) {
      modelKey = key;
      const id = poseAt(t).pose.id;
      const label = altText(who, id, poseAt(t).pose.name, smug, red);
      mount(buildSkeleton(id, pride, { mood, gaze: gazeCur, ...(gesture ? { gesture } : {}), ...(fingers !== undefined ? { fingers } : {}), look: eyes, ...(peek ? { peek } : {}), cast: { quirks: who.quirks, number: who.number, card: who.card, prop: who.prop, kind: who.kind, variant: who.variant } }), label);
    }
    if (smug !== drawnSmug) {
      drawnSmug = smug;
      smugEl.textContent = smug;
    }
    if (!refs || !model) {
      raf = requestAnimationFrame(frame);
      return;
    }

    // loudness: rattle and exposure
    smooth = red ? level : smooth + (level - smooth) * (level > smooth ? 0.5 : 0.12);
    const look = loudLook(smooth, red);
    const rat = rattleOffset(look.rattle, ts);
    const fx = beltFx(fxAt < 0 ? -1 : ts - fxAt, red);

    // the pose: snap into it, hold it, tremble before the next one
    let figure = "";
    if (mood === "pose" && !red) {
      // a gesture breaks the pose and the return snaps back, like the pose change itself
      const gestureK = Math.min(1, Math.max(0, (ts - gestureSnapAt) / SNAP_MS));
      const snap = snapOffset(Math.min(clock.snap, gestureK), red);
      const tx = trembleX(clock.tremble, ts, red);
      if (snap.rot !== 0 || snap.scale !== 1 || tx !== 0) figure = `translate(${tx.toFixed(2)} 0) translate(120 172) rotate(${snap.rot.toFixed(2)}) scale(${snap.scale.toFixed(3)}) translate(-120 -172)`;
    }
    put("fig", refs.fig, "transform", figure);
    const at = (a: number, ph: number): string => (rat.x === 0 && rat.y === 0 ? "" : `translate(${(rat.x * a).toFixed(2)} ${(rat.y * a * ph).toFixed(2)})`);
    put("torso", refs.torso, "transform", at(1, 1));
    put("arms", refs.arms, "transform", at(0.8, -1));

    // the jaw drops while the skull listens; the head turns by squashing across its centre
    const jawTarget = listening ? 0.7 + 0.3 * look.exposure : 0;
    jawOpen = red ? jawTarget : jawOpen + (jawTarget - jawOpen) * 0.25;
    // the secret: the jaw clacks out the first notes of the xylophone (the notes sound even with reduced motion, the jaw does not move)
    if (secret) {
      const since = ts - secret.at;
      const beat = STEP_MS * 1.5;
      const count = Math.min(SECRET_BARS.length, Math.floor(since / beat) + 1);
      while (secret.played < count) o.sound.note(freqOf(SECRET_BARS[secret.played++]!, 0));
      if (!red && since < SECRET_BARS.length * beat) jawOpen = since % beat < beat * 0.5 ? 1 : 0;
      if (since > SECRET_BARS.length * beat + 150) secret = null;
    }
    const drop = jawOpen * 8;
    const j = model.jaw;
    put("jaw", refs.jaw, "transform", drop < 0.05 ? "" : j.side ? `rotate(${(jawOpen * 20).toFixed(2)} ${j.hx} ${j.hy})` : `translate(${(j.ax * drop).toFixed(2)} ${(j.ay * drop).toFixed(2)})`);
    const hx = model.head.x;
    const headT = `${at(0.6, 1)} ${scale === 1 ? "" : `translate(${hx} 0) scale(${scale.toFixed(3)} 1) translate(${-hx} 0)`}`.trim();
    put("head", refs.head, "transform", headT);

    // the belt clamps on after the old name has burned
    put("belt", refs.belt, "transform", fx.beltDy === 0 ? "" : `translate(0 ${fx.beltDy.toFixed(2)})`);
    put("beltOpacity", refs.belt, "opacity", fx.beltOpacity >= 1 ? "" : fx.beltOpacity.toFixed(2));

    // the rib xylophone
    if (xylo) {
      const since = ts - xylo.at;
      const notes = since < 0 ? 0 : Math.min(xylo.steps.length, Math.floor(since / STEP_MS) + 1);
      while (xylo.played < notes) o.sound.note(xylo.steps[xylo.played++]!.freq);
      const n = litSteps(xylo.steps.length, since, red);
      litKey = xylo.steps.slice(0, n).map((s) => s.bar).join(",");
      if (since > xylo.steps.length * STEP_MS + 1200) {
        xylo = null;
        litKey = "";
      }
    }
    if (cache["lit"] !== litKey) {
      cache["lit"] = litKey;
      applyLit();
    }

    // the 5 seconds: a fuse along the edge; when my own hold ends by the clock, the plate goes dark for a beat
    let left: number | null = (mineEnd ?? watchEnd) === null ? null : (mineEnd ?? watchEnd)! - ts;
    if (left !== null && left <= 0) {
      if (mineEnd !== null) {
        mineEnd = null;
        darkAt = ts;
        o.announce(en.plate.timeUp);
      }
      left = null;
    }
    if (left === null) {
      style(fuseBar, "fb", "transform", "scaleX(1)");
      style(fuseBar, "fo", "opacity", "0.2");
      style(fuseSpark, "so", "opacity", "0");
    } else {
      const k = fuseLeft(left, red);
      style(fuseBar, "fb", "transform", `scaleX(${k.toFixed(3)})`);
      style(fuseBar, "fo", "opacity", "1");
      style(fuseSpark, "so", "opacity", "1");
      style(fuseSpark, "st", "transform", `translateX(${(k * width).toFixed(1)}px)`);
    }
    stage.classList.toggle("tremble", clock.leftMs < TREMBLE_MS && mood === "pose");

    // light: exposure follows the voice; the belt moving flashes; the plate goes dark at the end of a hold
    const exposure = Math.max(look.exposure, fx.bloom);
    style(bloom, "bl", "opacity", (exposure * 0.9).toFixed(2));
    style(host, "ho", "opacity", (ent.skeleton * (0.8 + 0.2 * exposure)).toFixed(2));

    // the card is pinned at the end of the entrance; the entry words and the pose call share one place and the words win
    style(cardEl, "cdo", "opacity", ent.card.toFixed(2));
    style(cardEl, "cdt", "transform", `translateY(${ent.cardDy.toFixed(1)}px)`);
    style(smugEl, "smo", "opacity", ent.card.toFixed(2));
    style(entryEl, "eno", "opacity", ent.text.toFixed(2));
    const call = callAt(t, red);
    const showCall = call.active && !ent.active;
    if (showCall && call.text !== drawnCall) {
      drawnCall = call.text;
      callEl.textContent = call.text;
    }
    style(callEl, "cao", "opacity", showCall ? call.opacity.toFixed(2) : "0");
    style(callEl, "cas", "transform", `scale(${(showCall ? call.scale : 1).toFixed(3)})`);

    // the props and acts that move: a drop falls, a towel sways, a rib pops out, a gold tooth glints (still when reduced)
    const popOn = mood === "pose" && !gesture;
    for (let n = 0; n < fxList.length; n++) {
      const f = fxList[n]!;
      if (f.kind === "glint") put(`fx${n}`, f.el, "opacity", glintAt(ts, red).toFixed(2));
      else if (f.kind === "drop") {
        const d = dropAt(ts, f.i, 4, red);
        put(`fx${n}`, f.el, "transform", `translate(0 ${(d.progress * (f.p[0] ?? 0)).toFixed(1)})`);
        put(`fo${n}`, f.el, "opacity", d.opacity.toFixed(2));
      } else if (f.kind === "sway") {
        const deg = swayAt(ts, red);
        put(`fx${n}`, f.el, "transform", deg === 0 ? "" : `rotate(${deg.toFixed(2)} ${f.p[0] ?? 0} ${f.p[1] ?? 0})`);
      } else if (f.kind === "tuft") {
        // the werewolf's fur: at every pose snap a tuft leaves the outline and settles on the floor (still: settled)
        const tu = tuftAt(clock.sinceMs, f.i, red);
        put(`fx${n}`, f.el, "transform", tu.p >= 1 ? "" : `translate(${((f.p[0] ?? 0) * (1 - tu.p)).toFixed(1)} ${((f.p[1] ?? 0) * (1 - tu.p * tu.p)).toFixed(1)})`);
        put(`fo${n}`, f.el, "opacity", tu.opacity >= 1 ? "" : tu.opacity.toFixed(2));
      } else if (f.kind === "pop") {
        const pp = popOn ? ribPopAt(clock.sinceMs, red) : { dx: 0, dy: 0, rot: 0 };
        put(`fx${n}`, f.el, "transform", pp.dx === 0 && pp.rot === 0 ? "" : `translate(${pp.dx.toFixed(2)} ${pp.dy.toFixed(2)}) rotate(${pp.rot.toFixed(2)} ${f.p[0] ?? 0} ${f.p[1] ?? 0})`);
      }
    }
    style(flash, "fl", "opacity", fx.flash.toFixed(2));
    style(after, "ao", "opacity", fx.afterimage.toFixed(2));
    style(after, "at", "transform", `scale(${fx.afterScale.toFixed(3)})`);
    style(dark, "dk", "opacity", darkness(ts - darkAt, red).toFixed(2));

    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i]!;
      const k = Math.min(1, Math.max(0, (ts - tw.start) / tw.ms));
      tw.fn(k);
      if (k >= 1) tweens.splice(i, 1);
    }
    for (const hook of frameHooks) hook(ts);
    raf = requestAnimationFrame(frame);
  }

  function recompute(): void {
    gazeTarget = gazeFor(listening, micState, holderIsMe);
  }

  function measure(): void {
    width = stage.clientWidth;
  }

  function onVisibility(): void {
    if (document.hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      document.documentElement.classList.add("away");
      for (const tw of tweens.splice(0)) tw.fn(1);
    } else {
      document.documentElement.classList.remove("away");
      if (!raf) raf = requestAnimationFrame(frame);
    }
  }

  return {
    start() {
      measure();
      if (typeof ResizeObserver === "function") new ResizeObserver(measure).observe(stage);
      else window.addEventListener("resize", measure);
      document.addEventListener("visibilitychange", onVisibility);
      stage.addEventListener("pointerdown", skip, { passive: true });
      // the idle clock starts when the page is ready (after the preface), not when the script loaded
      idleSince = performance.now();
      host.addEventListener("click", (e) => {
        const target = e.target as Element | null;
        if (!target || typeof target.closest !== "function" || !target.closest('[data-g="head"]')) return;
        const r = secretTap(taps, performance.now());
        taps = r.taps;
        if (r.fire) secret = { at: performance.now(), played: 0 };
      });
      if (!document.hidden && !raf) raf = requestAnimationFrame(frame);
    },
    setBelt(b) {
      if (latest && b.version > latest.version) {
        const now = performance.now();
        pending = { at: Math.max(now, scoreEnd), old: pending?.old ?? beltShown ?? latest };
        o.announce(en.plate.beltMoved(latest.name, b.name, b.score));
      }
      latest = b;
      if (!beltShown) beltShown = b;
    },
    setMic(state, mine) {
      micState = state;
      holderIsMe = mine;
      recompute();
    },
    setListening(on) {
      // taking the microphone ends the entrance: it never blocks the game
      if (on) skip();
      listening = on;
      if (!on) level = 0;
      recompute();
    },
    holdStart(leftMs) {
      mineEnd = performance.now() + Math.max(0, leftMs);
      silentSince = performance.now();
    },
    touch() {
      idleSince = performance.now();
      if (nudgeAt >= 0) {
        nudgeAt = -1;
        lastNudgeEnd = idleSince;
        o.say(null);
      }
      if (nudgeSaid) {
        nudgeSaid = false;
        o.say(null);
      }
    },
    setPressed() {
      pressed = true;
    },
    setQueue(waiting) {
      queue = Number.isFinite(waiting) ? Math.max(0, Math.floor(waiting)) : 0;
    },
    holdEnd(early) {
      if (early) mineEnd = null;
      level = 0;
    },
    watchFuse(leftMs) {
      watchEnd = leftMs === null ? null : performance.now() + Math.max(0, leftMs);
    },
    setLevel(v) {
      level = Number.isFinite(v) ? v : 0;
      if (level >= SPEECH_LEVEL) silentSince = performance.now();
    },
    score(parts, total) {
      const steps = stepsFor(parts, total);
      if (steps.length === 0) {
        scoreEnd = 0;
        return;
      }
      const at = performance.now() + 150;
      xylo = { at, steps, played: 0 };
      scoreEnd = at + steps.length * STEP_MS + 300;
    },
    kept(beltScore) {
      event = { kind: "kept", at: Math.max(performance.now(), scoreEnd) };
      o.announce(en.plate.keptOf(noun(), beltScore));
    },
    refuse() {
      event = { kind: "refused", at: performance.now() };
      o.announce(en.plate.turnedOf(noun()));
    },
    setAudience(n, total) {
      if (n !== shown) {
        shown = n;
        stand.querySelectorAll("svg").forEach((el) => el.remove());
        stand.insertAdjacentHTML("afterbegin", SKULL.repeat(n));
      }
      if (cheers >= 0 && total > cheers && n > 0) {
        const count = Math.min(total - cheers, n, 6);
        const skulls = stand.querySelectorAll("svg");
        for (let i = 0; i < count; i++) clackOne(skulls[(cursor + i) % n]);
        cursor += count;
        o.sound.clack();
      }
      cheers = total;
    },
    myCheer() {
      clackOne(stand.querySelector("svg"));
      if (cheers >= 0) cheers += 1;
      o.sound.clack();
    },
    tween(ms, fn) {
      if (document.hidden || reduced() || ms <= 0) {
        fn(1);
        return;
      }
      tweens.push({ start: performance.now(), ms, fn });
    },
    onFrame(fn) {
      frameHooks.push(fn);
    },
  };

  function clackOne(el: Element | null | undefined): void {
    if (!el) return;
    el.classList.add("clack");
    setTimeout(() => el.classList.remove("clack"), reduced() ? 1500 : 600);
  }
}
