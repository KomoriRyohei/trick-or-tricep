/**
 * A pose is one face as numbers only: 57 channels, each 0..255. No image, no video, no landmark coordinates.
 *
 * 51 channels are MediaPipe blendshapes (how far each part of the face has moved), measured from the
 * person's own resting face, so that a naturally upturned mouth does not count as a smile.
 * 6 channels are the direction of the head (turn left/right, tilt up/down, lean left/right), also from rest.
 */
export const BLENDSHAPES = [
  "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight",
  "cheekPuff", "cheekSquintLeft", "cheekSquintRight",
  "eyeBlinkLeft", "eyeBlinkRight", "eyeLookDownLeft", "eyeLookDownRight", "eyeLookInLeft", "eyeLookInRight",
  "eyeLookOutLeft", "eyeLookOutRight", "eyeLookUpLeft", "eyeLookUpRight", "eyeSquintLeft", "eyeSquintRight",
  "eyeWideLeft", "eyeWideRight",
  "jawForward", "jawLeft", "jawOpen", "jawRight",
  "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthFrownLeft", "mouthFrownRight", "mouthFunnel",
  "mouthLeft", "mouthLowerDownLeft", "mouthLowerDownRight", "mouthPressLeft", "mouthPressRight", "mouthPucker",
  "mouthRight", "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper",
  "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight", "mouthUpperUpLeft", "mouthUpperUpRight",
  "noseSneerLeft", "noseSneerRight",
] as const;

export const HEAD = ["headTurnLeft", "headTurnRight", "headUp", "headDown", "headLeanLeft", "headLeanRight"] as const;

export const CHANNELS: readonly string[] = [...BLENDSHAPES, ...HEAD];
export const POSE_BYTES = CHANNELS.length; // 57

/** One raw reading from the tracker: blendshape scores 0..1 by name, and head angles in radians. */
export interface RawFace {
  shapes: Readonly<Record<string, number>>;
  yaw: number;
  pitch: number;
  roll: number;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const finite = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Head angles saturate at this many radians (about 34 degrees) from rest. */
const HEAD_RANGE = 0.6;

/**
 * Turn a raw reading into a pose, relative to the person's resting face.
 * A blendshape at its resting value becomes 0, and fully moved becomes 255.
 */
export function toPose(face: RawFace, rest: RawFace): Uint8Array {
  const out = new Uint8Array(POSE_BYTES);
  BLENDSHAPES.forEach((name, i) => {
    const base = clamp01(finite(rest.shapes[name]));
    const value = clamp01(finite(face.shapes[name]));
    out[i] = Math.round(clamp01((value - base) / Math.max(0.25, 1 - base)) * 255);
  });
  const signed = [finite(face.yaw) - finite(rest.yaw), finite(face.pitch) - finite(rest.pitch), finite(face.roll) - finite(rest.roll)];
  signed.forEach((delta, k) => {
    out[BLENDSHAPES.length + k * 2] = Math.round(clamp01(delta / HEAD_RANGE) * 255);
    out[BLENDSHAPES.length + k * 2 + 1] = Math.round(clamp01(-delta / HEAD_RANGE) * 255);
  });
  return out;
}

/** The pose as a map from channel name to 0..1, for drawing. */
export function channels(pose: Uint8Array): Record<string, number> {
  const out: Record<string, number> = {};
  CHANNELS.forEach((name, i) => (out[name] = (pose[i] ?? 0) / 255));
  return out;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** 57 bytes as 76 base64 characters. */
export function encodePose(pose: Uint8Array): string {
  if (pose.length !== POSE_BYTES) throw new RangeError(`a pose is exactly ${POSE_BYTES} bytes`);
  let out = "";
  for (let i = 0; i < pose.length; i += 3) {
    const n = (pose[i]! << 16) | ((pose[i + 1] ?? 0) << 8) | (pose[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + B64[n & 63]!;
  }
  return out;
}

/**
 * Accepts only the exact shape of an encoded pose: 76 base64 characters that decode to 57 bytes.
 * Anything else (a longer string, a data URL, an object) is refused, so nothing but these numbers can be stored.
 */
export function decodePose(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || text.length !== (POSE_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+$/.test(text)) return null;
  const out = new Uint8Array(POSE_BYTES);
  for (let i = 0, o = 0; i < text.length; i += 4) {
    const n = (B64.indexOf(text[i]!) << 18) | (B64.indexOf(text[i + 1]!) << 12) | (B64.indexOf(text[i + 2]!) << 6) | B64.indexOf(text[i + 3]!);
    out[o++] = (n >> 16) & 255;
    out[o++] = (n >> 8) & 255;
    out[o++] = n & 255;
  }
  return out;
}

/** Element-wise median of several poses: one steady pose from a short burst of frames. */
export function medianPose(poses: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(POSE_BYTES);
  if (poses.length === 0) return out;
  for (let i = 0; i < POSE_BYTES; i++) {
    const column = poses.map((p) => p[i] ?? 0).sort((a, b) => a - b);
    out[i] = column[column.length >> 1]!;
  }
  return out;
}
