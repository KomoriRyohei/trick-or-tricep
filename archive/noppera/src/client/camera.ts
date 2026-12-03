import type { RawFace } from "../face/pose.ts";

/**
 * The camera is used only to turn the face into numbers, inside the browser.
 * The video element is never shown, and no frame is drawn, kept or sent anywhere.
 * The tracker (MediaPipe FaceLandmarker) and its model are served from this same origin.
 */
export interface Camera {
  /** The latest reading, or null while no face is in view. */
  read(): RawFace | null;
  /** Stops every camera track at once. */
  stop(): void;
  delegate: string;
}

interface Landmarker {
  detectForVideo(video: HTMLVideoElement, time: number): {
    faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[];
    facialTransformationMatrixes?: { data: number[] }[];
  };
}

let landmarker: Landmarker | null = null;
let delegate = "";

async function loadLandmarker(force?: string): Promise<Landmarker> {
  const base = new URL("/mediapipe", location.href).href;
  const vision = await import(/* @vite-ignore */ `${base}/vision_bundle.mjs`);
  const fileset = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
  let failure: unknown;
  for (const dg of force ? [force] : ["GPU", "CPU"]) {
    try {
      const made = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL("/models/face_landmarker.task", location.href).href, delegate: dg },
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        runningMode: "VIDEO",
        numFaces: 1,
      });
      delegate = dg;
      return made as Landmarker;
    } catch (error) {
      failure = error;
    }
  }
  throw failure ?? new Error("the face tracker could not start");
}

export async function startCamera(video: HTMLVideoElement): Promise<Camera> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    audio: false,
  });
  const stop = () => {
    cancelAnimationFrame(timer);
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  let timer = 0;
  try {
    video.srcObject = stream;
    await video.play();
    landmarker ??= await loadLandmarker(new URLSearchParams(location.search).get("dg")?.toUpperCase());
  } catch (error) {
    stop();
    throw error;
  }

  let latest: RawFace | null = null;
  let lastFrame = -1;
  let lastRun = 0;
  let failures = 0;
  // One reader: each new camera frame is analysed once, at most about 25 times a second.
  const sample = (now: number) => {
    timer = requestAnimationFrame(sample);
    if (!landmarker || !video.videoWidth || video.currentTime === lastFrame || now - lastRun < 38) return;
    lastFrame = video.currentTime;
    lastRun = now;
    try {
      const result = landmarker.detectForVideo(video, now);
      const shapes = result.faceBlendshapes?.[0];
      const m = result.facialTransformationMatrixes?.[0]?.data;
      failures = 0;
      if (!shapes) {
        latest = null;
        return;
      }
      const byName: Record<string, number> = {};
      for (const c of shapes.categories) byName[c.categoryName] = c.score;
      // The matrix is column-major. Its third column is the way the face points (x right, y up, z toward the camera).
      latest = {
        shapes: byName,
        yaw: m ? Math.atan2(m[8]!, m[10]!) : 0,
        pitch: m ? Math.asin(Math.max(-1, Math.min(1, m[9]!))) : 0,
        roll: m ? -Math.atan2(m[1]!, m[0]!) : 0,
      };
    } catch {
      latest = null;
      // A GPU tracker that loads but cannot run is replaced by the CPU one.
      if (++failures >= 3 && delegate === "GPU") {
        landmarker = null;
        void loadLandmarker("CPU").then((made) => (landmarker = made));
      }
    }
  };
  timer = requestAnimationFrame(sample);
  return { read: () => latest, stop, delegate };
}

/** The average of several readings: a person's resting face. */
export function averageFace(faces: readonly RawFace[]): RawFace {
  const shapes: Record<string, number> = {};
  for (const face of faces) for (const [name, value] of Object.entries(face.shapes)) shapes[name] = (shapes[name] ?? 0) + value / faces.length;
  const mean = (pick: (f: RawFace) => number) => faces.reduce((sum, f) => sum + pick(f), 0) / faces.length;
  return { shapes, yaw: mean((f) => f.yaw), pitch: mean((f) => f.pitch), roll: mean((f) => f.roll) };
}
