/**
 * The hall as a scene (requirements 23.38 to 23.45): where the seated people sit, how the placing reads. Pure: numbers and strings
 * in, numbers and strings out; the page draws them. Positions are percentages (0 to 100) of the scene's box.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the audience sees of the seats: rows back to front, each a curved row. `cap` is the number of seats. */
export const SEAT_ROWS = [
  { cap: 9, y: 8, s: 0.6 },
  { cap: 9, y: 21, s: 0.74 },
  { cap: 8, y: 34, s: 0.88 },
  { cap: 8, y: 47, s: 1 },
] as const;
const X_FROM = 7;
const X_TO = 93;
/** How many people one row holds before the next row starts (so that names have room). */
const COMFORT = 4;
/** The most that is drawn (the server lists at most this many). */
export const MAX_SEATED = 24;

/** Where the stage monitor stands (a third of the width, the top 46 %): no head is drawn there. */
export const MONITOR_BOX: Box = { x: 66, y: 0, w: 34, h: 44 };

/** The height of a head with its name under it, in percent of the scene (before the row's scale). */
const HEAD_H = 8;
/** Half the width of a head, in percent of the scene. */
const HEAD_HALF = 4;

/** True when a head (with its name) seated at (x, y) would touch the box. Used to keep the seats out from under the monitor. */
export function touchesBox(box: Box, x: number, y: number): boolean {
  return x + HEAD_HALF >= box.x && x - HEAD_HALF <= box.x + box.w && y + HEAD_H >= box.y && y <= box.y + box.h;
}

export interface SeatSlot {
  row: number;
  /** The seat's place in its row, 0 at the left. */
  col: number;
  x: number;
  y: number;
  /** Scale of the head and its name: smaller at the back. */
  s: number;
  /** The index of the person seated here (0 to n - 1), or null for an empty seat. */
  person: number | null;
}

const finite = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/** The seats of a row: evenly spaced, the ends a little lower than the middle (the rows curve round the stage). */
function rowSeats(row: number): SeatSlot[] {
  const r = SEAT_ROWS[row]!;
  const cap: number = r.cap;
  return Array.from({ length: cap }, (_, col) => {
    const u = cap === 1 ? 0.5 : col / (cap - 1);
    const x = X_FROM + u * (X_TO - X_FROM);
    const bow = ((x - 50) / 43) ** 2;
    return { row, col, x, y: r.y + 3 * bow, s: r.s, person: null };
  });
}

/** `count` indices out of `length`, as evenly spread as they can be (all different). */
function spread(length: number, count: number): number[] {
  if (count >= length) return Array.from({ length }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    let at = Math.min(length - 1, Math.max(0, Math.round(((i + 0.5) * length) / count - 0.5)));
    while (out.includes(at)) at += 1;
    out.push(at);
  }
  return out;
}

/**
 * Every seat of the hall, with the `n` people seated in them. Seats inside `avoid` (the monitor) do not exist. The front rows fill
 * first with a few people each, spread along the row, then the rows fill up; people that do not fit are not drawn. Any `n` (a
 * number that is not a whole number from 0 to 40 counts as 0 or is cut) gives finite positions inside the box.
 */
export function seatLayout(n: number, avoid: Box | null = MONITOR_BOX): SeatSlot[] {
  const people = Math.min(MAX_SEATED, Math.max(0, Math.floor(finite(n))));
  const rows = SEAT_ROWS.map((_, i) => rowSeats(i).filter((s) => !(avoid && touchesBox(avoid, s.x, s.y))));
  const take = rows.map(() => 0);
  let left = people;
  // pass 1: a few in each row, the front row first; pass 2: whatever room is left, the front row first
  for (const limit of [COMFORT, Infinity]) {
    for (let r = rows.length - 1; r >= 0 && left > 0; r--) {
      const room = Math.min(limit, rows[r]!.length) - take[r]!;
      const put = Math.max(0, Math.min(room, left));
      take[r]! += put;
      left -= put;
    }
  }
  let next = 0;
  const out: SeatSlot[] = [];
  for (let r = rows.length - 1; r >= 0; r--) {
    const seats = rows[r]!;
    const taken = new Set(spread(seats.length, take[r]!));
    seats.forEach((s, i) => out.push({ ...s, person: taken.has(i) ? next++ : null }));
  }
  // back to front, so that a nearer head is drawn over a farther one
  return out.sort((a, b) => a.row - b.row || a.col - b.col);
}

// ---- the whole scene ----------------------------------------------------------------------------------------------------------
export type SceneView = "stage" | "seat";
/** What each view is made of. The scene has ALL of them from the first state the page gets, with a round or without one. */
export const STAGE_PARTS = ["rows", "seats", "judges", "table", "monitor", "footlights"] as const;
export const SEAT_PARTS = ["curtain", "stage", "five", "judges", "frontRow", "footlights"] as const;
export const ENTRANTS = 5;

export interface SceneIn {
  /** The people seated (the audience list's length). */
  audience: number;
  /** The round as the state says it, or `null` before any round. */
  round: { running: boolean; phase: string; poseId: string | null } | null;
}

export interface Scene {
  view: SceneView;
  parts: readonly string[];
  /** The seats of the athlete's view (empty for the seats' view). */
  seats: SeatSlot[];
  entrants: number;
  /** The pose every entrant without a camera strikes; `null` is "at ease" (between rounds). */
  entrantPose: string | null;
  /** The judges hold their cards up (after the reaction, and through the placing); between rounds they are down until a call is scored. */
  cardsUp: boolean;
}

/** The scene of a view for a state. Pure: it never depends on a round being there. */
export function sceneOf(view: SceneView, input: SceneIn): Scene {
  const r = input.round;
  const running = r !== null && r.running;
  return {
    view,
    parts: view === "stage" ? [...STAGE_PARTS] : [...SEAT_PARTS],
    seats: view === "stage" ? seatLayout(input.audience) : [],
    entrants: ENTRANTS,
    entrantPose: running ? r.poseId : null,
    cardsUp: r !== null && (!r.running || r.phase === "score"),
  };
}

// ---- the placing --------------------------------------------------------------------------------------------------------------
export interface PlacingIn {
  place: number;
  name: string;
  house: boolean;
  real: number;
  staged: number;
  total: number;
}

export interface PlacingRow {
  rank: number;
  place: number;
  name: string;
  house: boolean;
  /** The viewer's own row (an athlete). */
  you: boolean;
  total: number;
  /** What part of the total was staged for a person (a house entrant's is all staged and is said by its one "house" mark). */
  staged: number;
}

const whole = (n: unknown): number => Math.max(0, Math.floor(finite(n)));

/** The rows of the list: the rank once, "house" once for a house entrant, the staged part only for a person. */
export function placingRows(entries: readonly PlacingIn[], youPlace: number | null): PlacingRow[] {
  return entries.map((e, i) => ({ rank: i + 1, place: e.place, name: e.name, house: e.house, you: youPlace !== null && e.place === youPlace && !e.house, total: whole(e.total), staged: e.house ? 0 : whole(e.staged) }));
}

export function ordinal(n: number): string {
  const k = whole(n);
  const tens = k % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][k % 10] ?? "th");
  return `${k}${suffix}`;
}

/** The one big line for the viewer: an athlete's own place, or a seat's favourite. Empty when there is nobody to speak about. */
export function placeLine(rows: readonly PlacingRow[], favourite: number | null): string {
  const mine = rows.find((r) => r.you);
  if (mine) return `You placed ${ordinal(mine.rank)}`;
  const fav = favourite === null ? undefined : rows.find((r) => r.place === favourite);
  return fav ? `Number ${fav.place + 1} placed ${ordinal(fav.rank)}` : "";
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** The list as HTML: one `<li>` per row, the rank once (`.rank`), "house" once (`.hm`), the viewer's row bold with "you". */
export function placingHtml(rows: readonly PlacingRow[]): string {
  const items = rows
    // the data of the row is also in attributes (rank, place, name, whether a house entrant, total), so that two phones' lists can be compared by data
    .map((r) => `<li class="${r.you ? "you" : ""}" data-rank="${r.rank}" data-place="${r.place}" data-name="${esc(r.name)}" data-h="${r.house ? 1 : 0}" data-total="${r.total}"><span class="rank">${r.rank}</span><span class="nm">${esc(r.name)}${r.house ? ` <i class="hm">house</i>` : ""}${r.you ? ` <b class="yu">you</b>` : ""}</span><span class="tt">${r.total}${r.staged > 0 ? ` <i class="sg">(${r.staged} staged)</i>` : ""}</span></li>`)
    .join("");
  return `<ol>${items}</ol>`;
}
