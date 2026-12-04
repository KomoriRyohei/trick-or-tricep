/**
 * The round on the hall's page (requirements 23.19 to 23.24, 23.38 to 23.45): the head judge's call in a banner row of its own, the
 * judges leaning toward the entrant being cheered, their marks held up on cards after they have reacted, words flying up from the
 * seats, and the placing. Only DOM work lives here. Every number comes from the state answer; the phase is worked out by `roundAt` from
 * the server's clock. Everything that moves has a text form (`#callBanner`, `#marksLine`, `#cheerLog`, `#placing`), and with reduced
 * motion nothing flies: the cards, the heads and the spot are still forms.
 */
import { hall } from "../copy/hall.ts";
import { confettiPieces, isGoodCheer, sweetSvg } from "../shared/party.ts";
import { awardRank, awardsShown, CALL_NAMES, introAt, roundAt } from "../shared/round.ts";
import { placeLine, placingHtml, placingRows } from "../shared/scene.ts";

export interface RoundView {
  n: number;
  start: number;
  running: boolean;
  /** The number call is on (25.14): no pose is called and no cheer is taken yet. */
  intro?: boolean;
  introStep?: number | null;
  call: number;
  msInCall?: number;
  phase: string;
  pose?: { id: string; name: string };
  lean: number | null;
  calls: { call: number; places: { place: number; pose: number; poseStaged: boolean; cheer: number; marks: { mirror: number; echo: number; old: number } }[] }[];
  cheers: { seq: number; name: string; text: string; place: number; call: number; at: number; total?: number }[];
  placing?: { place: number; name: string; house: boolean; real: number; staged: number; total: number }[];
}

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const esc = (s: string): string => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const reduced = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Nothing moves while the tab is hidden (requirements 24.14): the page's CSS pauses every animation while `data-away` is set.
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.documentElement.toggleAttribute("data-away", document.hidden));

let seen = 0;
/** The round whose placing has had its confetti. */
let confettiFor = -1;
let current: RoundView | null = null;
let skew = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
/** Called with a shown cheer (once) so the stage view can fly it. */
let onCheer: (c: RoundView["cheers"][number]) => void = () => {};

export function onShownCheer(fn: (c: RoundView["cheers"][number]) => void): void {
  onCheer = fn;
}

/** The number call is spoken once for each half of it with the browser's speech synthesis, where there is one: nothing is recorded or sent (25.14). */
let spoken = "";
function speakCall(key: string, text: string): void {
  if (spoken === key || document.hidden) return;
  spoken = key;
  try {
    if (typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    speechSynthesis.speak(u);
  } catch {
    /* no voice here: the caption says it */
  }
}

function paintBanner(): void {
  const r = current;
  const banner = $("callBanner");
  const plate = $("plate");
  // the placing panel has its own heading: the banner steps aside, so that no text shows through anything
  if (!r || !$("placing").hidden) {
    banner.hidden = true;
    plate.removeAttribute("data-lively");
    return;
  }
  const now = Date.now() + skew;
  banner.hidden = false;
  // the number call comes first: the numbers are called, in a caption and aloud, and no pose is called yet (25.14)
  const intro = introAt(r.start, now);
  if (intro) {
    const text = hall.introCaption[intro.step] ?? "";
    $("callHead").textContent = hall.introHead;
    $("callPhase").textContent = `${text} ${hall.introWait}`;
    plate.removeAttribute("data-lively");
    for (const el of document.querySelectorAll<HTMLElement>(".judges")) el.dataset.phase = "call";
    speakCall(`${r.n}:${intro.step}`, text);
    return;
  }
  const c = roundAt(r.start, now);
  if (!c.running) {
    $("callHead").textContent = hall.roundOver;
    $("callPhase").textContent = "";
    plate.removeAttribute("data-lively");
    return;
  }
  // the name comes from the call's number alone, so that the page's clock and the state's older pose can never disagree (25.23)
  $("callHead").textContent = hall.callHead(c.call, CALL_NAMES[c.call] ?? "");
  // the posedown is free posing and the crowd is at its liveliest: every fan up, the phone lights swaying (25.16)
  const posedown = c.call === 2;
  $("callPhase").textContent = (posedown ? hall.posedownPhase : hall.phase)[c.phase] ?? "";
  plate.toggleAttribute("data-lively", posedown);
  for (const el of document.querySelectorAll<HTMLElement>(".judges")) el.dataset.phase = c.phase;
}

let lastFocus: number | null = null;
let lastYou: number | null = null;

/**
 * The awards (25.17, 25.18): after the round the placing is announced from the last place up, one place every `AWARD_STEP_MS`, on the
 * server's clock. The list shows only the places announced so far; the confetti and the big line come with the winner, not before.
 */
function paintPlacing(): void {
  const r = current;
  const panel = $("placing");
  const start = $("startButton");
  if (!r) {
    panel.hidden = true;
    return;
  }
  const now = Date.now() + skew;
  const over = !roundAt(r.start, now).running;
  const entries = r.placing;
  const n = entries?.length ?? 5;
  const k = over && entries ? awardsShown(r.start, now, n) : 0;
  // a new round may be started once the winner has been announced
  start.hidden = !over ? true : entries === undefined || k < n;
  if (!entries || k === 0) {
    panel.hidden = true;
    delete panel.dataset.sig;
    return;
  }
  const rank = awardRank(k, n);
  const all = placingRows(entries, lastYou);
  const rows = all.filter((x) => x.rank >= rank);
  const said = all.find((x) => x.rank === rank)!;
  const done = k >= n;
  const big = done ? placeLine(all, lastYou === null ? lastFocus : null) : "";
  const html =
    `<h2>${hall.awardsHead}</h2><p class="over">${hall.roundOver}</p>` +
    `<p class="award" role="status">${esc(hall.award(rank, said.place + 1, said.name, said.house))}</p>` +
    `${big === "" ? "" : `<p class="big">${esc(big)}</p>`}${placingHtml(rows)}<p class="note">${hall.swayed}</p><p class="note">${hall.stagedNote}</p>`;
  panel.hidden = false;
  // written only when it changes, so that the numbers' pop-in does not start again at every look
  if (panel.dataset.sig !== html) {
    panel.dataset.sig = html;
    panel.innerHTML = html;
  }
  // the confetti falls when the winner is announced, once for each round
  if (done && confettiFor !== r.n) {
    confettiFor = r.n;
    throwConfetti($("flyLayer"), r.n, 36);
  }
}

/**
 * The judges hold their cards up (23.43): one number each, readable, and a mood (a nod for a good mark, a wince for a poor one). With
 * `null` the cards go down. Both views have the same three judges, in the same order: symmetry, crowd, 1911.
 */
function cards(marks: { mirror: number; echo: number; old: number } | null): void {
  const values = marks ? [marks.mirror, marks.echo, marks.old] : [];
  for (const row of document.querySelectorAll<HTMLElement>(".judges")) {
    row.querySelectorAll<HTMLElement>(".judge").forEach((j, i) => {
      const v = values[i];
      if (v === undefined) {
        delete j.dataset.up;
        delete j.dataset.mood;
        return;
      }
      j.dataset.up = "1";
      j.dataset.mood = v >= 50 ? "nod" : "wince";
      const t = j.querySelector(".cardnum");
      if (t) t.textContent = String(v);
    });
  }
}

/**
 * Draw what the round says. `focus` is the place the cards and the marks line speak about (the favourite, or the athlete's own place);
 * `youPlace` is the athlete's own place (null for a seat).
 */
export function renderRound(round: RoundView | null | undefined, serverNow: number, focus: number | null, youPlace: number | null): void {
  skew = serverNow - Date.now();
  current = round ?? null;
  const start = $("startButton");
  const running = current !== null && roundAt(current.start, serverNow).running;
  lastFocus = focus;
  lastYou = youPlace;
  start.textContent = hall.start;
  if (current === null) {
    start.hidden = false;
    $("placing").hidden = true;
    $("marksLine").textContent = "";
    $("cardFor").textContent = "";
    cards(null);
    paintBanner();
    return;
  }
  // the judges lean toward the entrant being cheered, in text too (23.21)
  const lean = running ? current.lean : null;
  for (const el of document.querySelectorAll<HTMLElement>(".judges")) el.style.setProperty("--lean", lean === null ? "0" : String((lean - 2) / 2));

  const shown = current.calls[current.calls.length - 1];
  const at = focus ?? 0;
  const p = shown?.places.find((x) => x.place === at);
  $("marksLine").textContent = lean !== null ? hall.lean(lean + 1) : p ? hall.marks(at + 1, p.marks.mirror, p.marks.echo, p.marks.old, p.poseStaged) : "";

  // the cards go up once the judges have reacted, and stay up to the end of the call (and through the placing)
  const clock = roundAt(current.start, serverNow);
  const up = p !== undefined && (!clock.running || clock.phase === "score");
  cards(up ? p.marks : null);
  $("cardFor").textContent = up ? hall.cardFor(at + 1) : "";

  // words from the seats: each shown cheer once, in the log and (stage view) flying up
  const fresh = current.cheers.filter((c) => c.seq > seen);
  if (fresh.length > 0) {
    seen = Math.max(seen, ...fresh.map((c) => c.seq));
    for (const c of fresh) {
      onCheer(c);
      // a cheer from the last few seconds makes its target bounce, and a good one throws confetti (a cheer from before the page opened does not)
      if (serverNow - c.at < 6000) celebrate(c, youPlace);
    }
  }
  $("cheerLog").innerHTML = current.cheers
    .slice(-3)
    .map((c) => `<li>${esc(c.name)}: “${esc(c.text)}” for number ${c.place + 1}${c.total === undefined ? "" : `, ${c.total}`}</li>`)
    .join("");

  // the placing (23.44, 25.17): opaque, the rank once, "house" once, the viewer's row bold with "you"; announced one place at a time
  paintPlacing();
  paintBanner();

  if (ticker === null) {
    ticker = setInterval(() => {
      if (document.hidden) return;
      paintPlacing();
      paintBanner();
    }, 250);
  }
}

/**
 * A cheer flies from the seat of the person who shouted toward the stage, its line growing as it comes (23.40). `from` is the seat in
 * percent of `box` (the scene). Not at all with reduced motion: the log has the words.
 */
export function flyWords(layer: HTMLElement, box: HTMLElement, from: { x: number; y: number }, c: RoundView["cheers"][number]): void {
  if (reduced()) return;
  const b = box.getBoundingClientRect();
  const l = layer.getBoundingClientRect();
  const x = b.left - l.left + (from.x / 100) * b.width;
  const y = b.top - l.top + (from.y / 100) * b.height + 24;
  // it lands in the band between the rows of seats and the judges' table: down to about 60 % of the scene's height, a little toward the
  // middle (each cheer lands a little differently, from its number, so that two do not sit on each other)
  const dx = (b.left - l.left + b.width * 0.5 - x) * 0.4 + (((c.seq * 53) % 9) - 4) * 6;
  const dy = Math.max(0, b.top - l.top + b.height * 0.6 - y);
  const el = document.createElement("div");
  el.className = "fly";
  el.textContent = `${c.name}: ${c.text}`.slice(0, 48);
  el.style.left = `${Math.max(0, Math.min(l.width - 40, x)).toFixed(0)}px`;
  el.style.top = `${y.toFixed(0)}px`;
  el.style.setProperty("--dx", `${dx.toFixed(0)}px`);
  el.style.setProperty("--dy", `${dy.toFixed(0)}px`);
  // the speech bubble is tilted a few degrees, each its own way (from the cheer's number: the same cheer always leans the same way)
  el.style.setProperty("--r", `${(((c.seq * 37) % 7) - 3) || 2}deg`);
  layer.append(el);
  setTimeout(() => el.remove(), 3400);
}

/** Confetti and sweets fall through the layer. The pieces are a pure function of the seed (`confettiPieces`). Still with reduced motion and while hidden. */
function throwConfetti(layer: HTMLElement, seed: number, n: number): void {
  if (reduced() || document.hidden) return;
  const l = layer.getBoundingClientRect();
  for (const p of confettiPieces(seed, n)) {
    const el = document.createElement("div");
    el.className = "bit";
    el.innerHTML = sweetSvg(p.kind, p.colour);
    el.style.left = `${p.x}%`;
    el.style.width = `${p.size}px`;
    el.style.animationDelay = `${p.delay}ms`;
    el.style.setProperty("--dx", `${((p.dx / 100) * l.width).toFixed(0)}px`);
    el.style.setProperty("--fall", `${(l.height + 60).toFixed(0)}px`);
    el.style.setProperty("--rot", `${p.rot}deg`);
    layer.append(el);
    setTimeout(() => el.remove(), 3400);
  }
}

/** A cheer lands: its target bounces (the cheered entrant on the seats' view, the monitor on the athlete's own), and a good one throws confetti. */
function celebrate(c: RoundView["cheers"][number], youPlace: number | null): void {
  const target = youPlace === null ? document.querySelector<HTMLElement>(`#seatStage .entrant[data-place="${c.place}"]`) : c.place === youPlace ? $("monitor") : null;
  if (target) {
    target.classList.remove("bounce");
    // the class is put on again on the next frame, so that a second cheer starts the bounce again
    requestAnimationFrame(() => {
      target.classList.add("bounce");
      setTimeout(() => target.classList.remove("bounce"), reduced() ? 2500 : 700);
    });
  }
  if (isGoodCheer(c.total)) throwConfetti($("flyLayer"), c.seq, 18);
}
