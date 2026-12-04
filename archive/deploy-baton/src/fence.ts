/**
 * The guard a deploy target keeps (Requirement 15.9). Pure, with no import, so that a target needs nothing else.
 *
 * `highest` is the highest fence the target has accepted so far, or `null` if it has accepted none.
 * A fence is accepted if it is a whole number from 0 up and is not lower than `highest`. An equal number is accepted:
 * the same holder acting again. Anything lower is stale, and anything that is not a whole number from 0 up is invalid.
 * A rejection gives back the same `highest`, so the target keeps what it had.
 *
 * What it does not do: it cannot tell that a number is old until a newer one has reached the target. A target that wants
 * more also asks the baton (`baton check`) right before it acts. The target must also make "read `highest`, compare,
 * write `highest`" one atomic step; this function only does the comparing.
 */
export type GuardResult =
  | { ok: true; highest: number }
  | { ok: false; highest: number | null; reason: "stale" | "invalid" };

export function acceptFence(highest: number | null, fence: unknown): GuardResult {
  if (typeof fence !== "number" || !Number.isSafeInteger(fence) || fence < 0) return { ok: false, highest, reason: "invalid" };
  if (highest !== null && fence < highest) return { ok: false, highest, reason: "stale" };
  return { ok: true, highest: fence };
}
