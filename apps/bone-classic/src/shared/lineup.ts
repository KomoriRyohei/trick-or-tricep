/**
 * The line-up of the five (requirements 25.10 to 25.12). Pure: numbers in, numbers out. After the scores of a call are held up the five are
 * re-arranged: the highest running total stands in the centre, the next two beside it, the last two at the ends. The numbers on the
 * entrants never change; only their positions do. Before any score the five stand in the order of their numbers.
 */
export const FIVE = 5;
/** The order in which the slots are filled, best first: the centre, the left and the right of it, then the two ends. */
export const SLOT_FILL = [2, 1, 3, 0, 4] as const;
/** The slot of the centre. */
export const CENTRE = 2;

const finite = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const whole = (n: unknown): number => Math.max(0, Math.floor(finite(n)));

/** What a page is told about one revealed call: for each place the pose score and the cheering of that call. */
export interface CallScores {
  places: readonly { place: number; pose: number; cheer: number }[];
}

/**
 * The running total of each of the five places over the calls whose scores are held up: the pose score and the cheering of each call,
 * added. Anything that is not a whole place from 0 to 4, or not a finite number, adds nothing.
 */
export function runningTotals(calls: readonly CallScores[]): number[] {
  const out = Array.from({ length: FIVE }, () => 0);
  for (const c of calls) {
    for (const p of c.places) {
      if (typeof p.place !== "number" || !Number.isInteger(p.place) || p.place < 0 || p.place >= FIVE) continue;
      out[p.place]! += whole(p.pose) + whole(p.cheer);
    }
  }
  return out;
}

/**
 * Who stands in each slot (slot 0 is the far left, slot 2 the centre): `result[slot]` is a place. A permutation of 0 to 4 for any totals
 * (a total that is missing or not a number counts as 0). The highest total takes the centre; a tie keeps the lower place nearer the centre.
 */
export function lineupOrder(totals: readonly number[]): number[] {
  const t = Array.from({ length: FIVE }, (_, i) => finite(totals[i]));
  const ranked = Array.from({ length: FIVE }, (_, i) => i).sort((a, b) => t[b]! - t[a]! || a - b);
  const slots = Array.from({ length: FIVE }, () => 0);
  SLOT_FILL.forEach((slot, rank) => {
    slots[slot] = ranked[rank]!;
  });
  return slots;
}

/** The line-up for the calls held up so far: the numbers' order before any score, `lineupOrder` of the running totals after. */
export const lineupOf = (calls: readonly CallScores[]): number[] => (calls.length === 0 ? Array.from({ length: FIVE }, (_, i) => i) : lineupOrder(runningTotals(calls)));

/** The slot each place stands in: the inverse of an order. `result[place]` is a slot. */
export function slotsOf(order: readonly number[]): number[] {
  const out = Array.from({ length: FIVE }, (_, i) => i);
  order.forEach((place, slot) => {
    if (Number.isInteger(place) && place >= 0 && place < FIVE) out[place] = slot;
  });
  return out;
}

/** The place in the centre of an order. */
export const centreOf = (order: readonly number[]): number => order[CENTRE] ?? CENTRE;

/** Where a slot is on the stage, in percent of its width: the five are spread evenly, the centre at 50. */
export const slotX = (slot: number): number => 10 + 20 * Math.min(FIVE - 1, Math.max(0, Math.floor(finite(slot))));
