import { DEFAULT_HOLD_MS, readHoldMs } from "../../../archive/deploy-baton/src/baton.ts";
import { DEFAULT_THRESHOLD } from "../../../archive/noppera/src/game/rule.ts";

/** The Worker's `vars` (wrangler.jsonc). On the Node servers these are `process.env`. */
export interface EdgeVars {
  /** The match score that takes the ghost. Default 60 (not to be changed before it is re-decided with real face data). */
  NOPPERA_THRESHOLD?: string;
  /** Deploy Baton's hold time in milliseconds, at least 1000. Default 10 minutes. */
  BATON_HOLD_MS?: string;
}

/** Same reading as the Node server: `Number(value)`, but a value that is not a number is refused instead of becoming NaN. */
export function readThreshold(env: EdgeVars): number {
  if (env.NOPPERA_THRESHOLD === undefined) return DEFAULT_THRESHOLD;
  const n = Number(env.NOPPERA_THRESHOLD);
  if (!Number.isFinite(n)) throw new RangeError(`NOPPERA_THRESHOLD must be a number, got "${env.NOPPERA_THRESHOLD}"`);
  return n;
}

export function readHold(env: EdgeVars): number {
  return readHoldMs({ BATON_HOLD_MS: env.BATON_HOLD_MS }) ?? DEFAULT_HOLD_MS;
}
