import { CHANNELS, POSE_BYTES } from "./pose.ts";

/**
 * A face made by hand, for when there is no camera: seven sliders that set the matching channels of a pose.
 * Sliders with two directions run from -1 to 1; the mouth opening runs from 0 to 1. Everything else stays 0.
 */
export interface Sliders {
  /** + raised, - lowered and drawn together. */
  brow: number;
  /** + wide open, - closed. */
  eye: number;
  /** + looking to the right of the screen, - to the left. */
  gaze: number;
  /** + corners up, - corners down. */
  smile: number;
  /** + lips pressed together, - lips pushed out. */
  lips: number;
  /** 0 closed, 1 wide open. */
  jaw: number;
  /** + head turned to the right of the screen, - to the left. */
  turn: number;
}

export const SLIDER_KEYS = ["brow", "eye", "gaze", "smile", "lips", "jaw", "turn"] as const satisfies readonly (keyof Sliders)[];
export const RESTING: Sliders = { brow: 0, eye: 0, gaze: 0, smile: 0, lips: 0, jaw: 0, turn: 0 };

/** For each slider: the channels its positive side fills, and the channels its negative side fills. */
const MAP: Record<keyof Sliders, [plus: string[], minus: string[]]> = {
  brow: [["browInnerUp"], ["browDownLeft", "browDownRight"]],
  eye: [["eyeWideLeft", "eyeWideRight"], ["eyeBlinkLeft", "eyeBlinkRight"]],
  gaze: [["eyeLookOutRight", "eyeLookInLeft"], ["eyeLookOutLeft", "eyeLookInRight"]],
  smile: [["mouthSmileLeft", "mouthSmileRight"], ["mouthFrownLeft", "mouthFrownRight"]],
  lips: [["mouthPressLeft", "mouthPressRight"], ["mouthPucker"]],
  jaw: [["jawOpen"], []],
  turn: [["headTurnRight"], ["headTurnLeft"]],
};
const at = (name: string) => CHANNELS.indexOf(name);
const clamp = (v: unknown, low: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(low, Math.min(1, v)) : 0);

/** The pose the sliders describe. */
export function sliderPose(sliders: Readonly<Partial<Sliders>>): Uint8Array {
  const pose = new Uint8Array(POSE_BYTES);
  for (const key of SLIDER_KEYS) {
    const value = clamp(sliders[key], key === "jaw" ? 0 : -1);
    const [plus, minus] = MAP[key];
    for (const name of value >= 0 ? plus : minus) pose[at(name)] = Math.round(Math.abs(value) * 255);
  }
  return pose;
}

/**
 * The slider settings closest to a pose: what of this face seven sliders can say.
 * Each side is the average of its channels, and the stronger side wins.
 */
export function slidersFrom(pose: ArrayLike<number>): Sliders {
  const out = { ...RESTING };
  const mean = (names: string[]) => (names.length ? names.reduce((sum, n) => sum + (Number(pose[at(n)]) || 0), 0) / names.length / 255 : 0);
  for (const key of SLIDER_KEYS) {
    const [plus, minus] = MAP[key];
    const up = mean(plus);
    const down = mean(minus);
    out[key] = up >= down ? up : -down;
  }
  return out;
}

/** A face as someone working with sliders has to match it: only what the sliders can express. */
export const sliderView = (pose: ArrayLike<number>): Uint8Array => sliderPose(slidersFrom(pose));
