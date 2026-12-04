/**
 * The athlete's pose pipeline on the stage phone (requirements 23.3, 23.23, 23.31, 23.32). It turns the camera's joints (found by
 * `camera.ts`, the ONLY file that opens a camera) into: the costume's own joints (mirrored, smoothed), the pose score of the called
 * pose, and the wire shape of the joint numbers. The picture is never shown, drawn, kept or sent; what leaves this phone is numbers.
 * Without a camera, or when it fails, the costume strikes the called pose by itself and the pose score is staged by the server.
 */
import { anglesFromLandmarks, figureFromLandmarks, mirrorJoints, neutralJoints, smoothJoints, stanceOf, type Joints } from "../shared/figure.ts";
import { bestSustained, isTagPose, KEYS, poseScore, TARGETS, UPPER_KEYS, type Sample } from "../shared/angles.ts";
import { REST, simulatedLandmarks } from "../shared/simpose.ts";
import { toWire, type WirePose } from "../shared/posedata.ts";
import { openCamera, type CameraSource, type CameraTrouble } from "./camera.ts";

export type CameraState = "off" | "starting" | "on" | CameraTrouble;

export interface Athlete {
  start(): Promise<CameraState>;
  stop(): void;
  state(): CameraState;
  /** Look at the newest joints and add a sample to the score of this call. Called about ten times a second. */
  poll(now: number, call: string, poseId: string | null): void;
  /** The best sustained match of this call, or null when there is no camera or nothing found. */
  score(call: string): number | null;
  /** The costume's own joints now (mirrored, smoothed). */
  joints(): Joints;
  wire(): WirePose;
  stance(): ReturnType<typeof stanceOf>;
  /** The legs were not found: the pose score counts the upper body only, and the page says so. */
  upperOnly(): boolean;
}

export function createAthlete(options: { simulated: boolean; acc: number }): Athlete {
  let source: CameraSource | null = null;
  let state: CameraState = "off";
  let joints = neutralJoints();
  let samples: Sample[] = [];
  let sampleCall = "";
  let upper = false;

  function take(landmarks: unknown[] | null, now: number, poseId: string | null): void {
    if (landmarks === null) return;
    const fig = figureFromLandmarks(landmarks, joints);
    // mirrored, as the athlete sees themselves, and smoothed so that the costume does not jitter
    joints = smoothJoints(joints, mirrorJoints(fig.joints), 0.5);
    if (poseId !== null && isTagPose(poseId)) {
      const angles = anglesFromLandmarks(landmarks);
      const legs = angles.thigh[0] !== null && angles.thigh[1] !== null;
      upper = !legs;
      samples.push({ t: now, score: poseScore(angles, TARGETS[poseId], legs ? KEYS : UPPER_KEYS) });
      if (samples.length > 80) samples = samples.slice(-80);
    }
  }

  return {
    async start() {
      if (options.simulated) {
        state = "on";
        return state;
      }
      state = "starting";
      try {
        source = await openCamera();
        state = "on";
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "missing";
        state = code === "denied" || code === "model" ? code : "missing";
      }
      return state;
    },
    stop() {
      source?.stop();
      source = null;
      if (state === "on" || state === "starting") state = "off";
    },
    state: () => state,
    poll(now, call, poseId) {
      if (call !== sampleCall) {
        sampleCall = call;
        samples = [];
      }
      if (options.simulated) {
        take(simulatedLandmarks(poseId ?? REST, options.acc), now, poseId);
        return;
      }
      if (source) take(source.latest(), now, poseId);
    },
    score(call) {
      if (call !== sampleCall || samples.length < 2) return null;
      return bestSustained(samples);
    },
    joints: () => joints,
    wire: () => toWire(joints),
    stance: () => stanceOf(joints),
    upperOnly: () => upper,
  };
}
