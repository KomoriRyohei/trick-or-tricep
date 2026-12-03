import { sampleWho } from "../copy/who.ts";
import { encodePose } from "../face/pose.ts";
import { sliderPose } from "../face/sliders.ts";
import type { Game } from "./game.ts";

/**
 * The fast-forward demo as data: sample visitors fail to copy the player's face, then one takes the ghost and lends a face.
 * Each step waits `delayMs`, moves the demo clock on by `skipMin`, then does its action. The Node server runs the steps
 * with sleeps; the edge runs one step per Durable Object alarm. Nothing here keeps time itself.
 */
export type DemoAction = { kind: "try"; id: string; name: string; effort: number } | { kind: "thief" } | { kind: "wear" };
export interface DemoStep {
  delayMs: number;
  skipMin: number;
  action: DemoAction;
}

const VISITORS: [id: string, name: string, effort: number][] = [
  ["sample-1", sampleWho("nairobi", 2), 0.2],
  ["sample-2", sampleWho("lisbon", 4), 0.3],
  ["sample-3", sampleWho("toronto", 5), 0.35],
];
const THIEF = { id: "sample-4", name: sampleWho("seoul", 3) };

export const DEMO_STEPS: readonly DemoStep[] = [
  ...VISITORS.flatMap(([id, name, effort]) =>
    [0, 1, 2].map((k): DemoStep => ({ delayMs: 650, skipMin: 4, action: { kind: "try", id, name, effort: effort + k * 0.02 } })),
  ),
  { delayMs: 1400, skipMin: 9, action: { kind: "thief" } },
  { delayMs: 1200, skipMin: 1, action: { kind: "wear" } },
];

/** How far the demo clock is ahead of the real one once `applied` steps have moved it. */
export const skippedMs = (applied: number): number =>
  DEMO_STEPS.slice(0, Math.max(0, applied)).reduce((sum, s) => sum + s.skipMin * 60_000, 0);

const scaled = (pose: Uint8Array, by: number) => pose.map((v) => Math.round(v * by));

/** Do one step. `key` makes a repeat of the step (an alarm that is retried) answer what it answered the first time. */
export async function performStep(game: Game, token: string, face: Uint8Array, step: DemoStep, key: string): Promise<void> {
  const a = step.action;
  if (a.kind === "try") {
    await game.attempt(token, a.id, { pose: scaled(face, a.effort), src: "cam", name: a.name }, key);
  } else if (a.kind === "thief") {
    const close = await game.attempt(token, THIEF.id, { pose: scaled(face, 0.8), src: "cam", name: THIEF.name }, key);
    if (!(close.ok && close.result.passed)) await game.attempt(token, THIEF.id, { pose: face, src: "cam", name: THIEF.name }, `${key}:b`);
  } else {
    await game.wear(token, THIEF.id, { t: encodePose(sliderPose({ smile: -0.8, brow: -0.8, lips: 0.6 })), src: "slider" }, key);
  }
}
