/**
 * The round on the hall's page (requirements 23.19 to 23.24): the head judge's call in large type, the judges leaning toward the
 * entrant being cheered, their marks held up after they have reacted, words flying up from the seats, and the placing. Only DOM
 * work lives here. Every number comes from the state answer; the phase is worked out by `roundAt` from the server's clock.
 * Everything that moves has a text form (`#callBanner`, `#marksLine`, `#cheerLog`, `#placing`), and with reduced motion nothing flies.
 */
import { hall } from "../copy/hall.ts";
import { roundAt } from "../shared/round.ts";

export interface RoundView {
  n: number;
  start: number;
  running: boolean;
  call: number;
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

let seen = 0;
let current: RoundView | null = null;
let skew = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
/** Called with a shown cheer (once) so the stage view can fly it. */
let onCheer: (c: RoundView["cheers"][number]) => void = () => {};

export function onShownCheer(fn: (c: RoundView["cheers"][number]) => void): void {
  onCheer = fn;
}

function paintBanner(): void {
  const r = current;
  const banner = $("callBanner");
  if (!r) {
    banner.hidden = true;
    return;
  }
  const c = roundAt(r.start, Date.now() + skew);
  banner.hidden = false;
  if (!c.running) {
    $("callHead").textContent = hall.roundOver;
    $("callPhase").textContent = "";
    return;
  }
  $("callHead").textContent = r.pose ? hall.callHead(c.call, r.pose.name) : "";
  $("callPhase").textContent = hall.phase[c.phase] ?? "";
  for (const el of document.querySelectorAll<HTMLElement>(".judges")) el.dataset.phase = c.phase;
}

/** Draw what the round says. `focus` is the place the marks line speaks about (the favourite, or the athlete's own place). */
export function renderRound(round: RoundView | null | undefined, serverNow: number, focus: number | null): void {
  skew = serverNow - Date.now();
  current = round ?? null;
  paintBanner();
  const start = $("startButton");
  const running = current !== null && roundAt(current.start, serverNow).running;
  start.hidden = running;
  start.textContent = hall.start;
  if (current === null) {
    $("placing").hidden = true;
    $("marksLine").textContent = "";
    return;
  }
  // the judges lean toward the entrant being cheered, in text too (23.21)
  const lean = running ? current.lean : null;
  for (const el of document.querySelectorAll<HTMLElement>(".judges")) el.style.setProperty("--lean", lean === null ? "0" : String((lean - 2) / 2));

  const shown = current.calls[current.calls.length - 1];
  const at = focus ?? 0;
  const p = shown?.places.find((x) => x.place === at);
  $("marksLine").textContent = lean !== null ? hall.lean(lean + 1) : p ? hall.marks(at + 1, p.marks.mirror, p.marks.echo, p.marks.old, p.poseStaged) : "";

  // words from the seats: each shown cheer once, in the log and (stage view) flying up
  const fresh = current.cheers.filter((c) => c.seq > seen);
  if (fresh.length > 0) {
    seen = Math.max(seen, ...fresh.map((c) => c.seq));
    for (const c of fresh) onCheer(c);
  }
  $("cheerLog").innerHTML = current.cheers
    .slice(-3)
    .map((c) => `<li>${esc(c.name)}: “${esc(c.text)}” for number ${c.place + 1}${c.total === undefined ? "" : `, ${c.total}`}</li>`)
    .join("");

  const panel = $("placing");
  if (!running && current.placing) {
    panel.hidden = false;
    panel.innerHTML = `<h2>${hall.placingHead}</h2><ol>${current.placing
      .map((e, i) => `<li><b>${hall.place(i)}</b> ${esc(e.name)}${e.house ? ` <i>${hall.houseLabel}</i>` : ""} ${e.total}${e.staged > 0 ? ` <i>(${e.house ? hall.houseTotal : `${e.staged} ${hall.staged}`})</i>` : ""}</li>`)
      .join("")}</ol><p>${hall.swayed}</p><p class="small">${hall.stagedNote}</p>`;
  } else panel.hidden = true;

  if (ticker === null) ticker = setInterval(() => (document.hidden ? undefined : paintBanner()), 250);
}

/** A word flying up from the seat of the person who shouted (23.28). Not at all with reduced motion: the log has the words. */
export function flyWords(host: HTMLElement, names: string[], c: RoundView["cheers"][number]): void {
  if (reduced()) return;
  const i = Math.max(0, names.indexOf(c.name));
  const el = document.createElement("div");
  el.className = "fly";
  el.textContent = `${c.name}: ${c.text}`.slice(0, 48);
  el.style.left = `${6 + (i % 5) * 18}%`;
  host.append(el);
  setTimeout(() => el.remove(), 2800);
}
