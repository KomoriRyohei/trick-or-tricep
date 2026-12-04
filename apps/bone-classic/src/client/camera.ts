/**
 * The tag team's camera (requirements 22.20, 22.21). THE ONLY FILE THAT OPENS A CAMERA. It exists to find the athlete's joints on this
 * device with MediaPipe Tasks Vision's PoseLandmarker, and for nothing else:
 *
 *   - The wasm runtime and the model are served from this site (`/vendor/...`, written by scripts/build-site.sh). No third party is asked.
 *   - The video element is kept off-screen. Its picture is handed to the landmarker and nowhere else: it is never shown, never drawn
 *     into a canvas, never read as pixels, never recorded and never sent. What comes out is a short list of joint numbers.
 *   - Those numbers stay in this page. The server receives one pose score, a number, with a shout.
 *   - Every track stops when the show ends, the page is hidden or left (`stop()`).
 *
 * `getUserMedia({ video })` is allowed by scripts/guard-privacy.sh in this file only. The pose detection runs from the plate's one
 * loop: `latest()` is called by the show about fifteen times a second, and detects only when the video has a new frame.
 */

/** Why the camera could not be used. The page says it with a monster joke and the plain instruction (copy/en.ts `tag.cameraTrouble`). */
export type CameraTrouble = "denied" | "missing" | "model";

export interface CameraSource {
  /** The landmarks of the newest frame (33 points of `{ x, y, visibility }`), or null when there is nothing new or nobody found. */
  latest(): unknown[] | null;
  /** Stop every track and let the model go. */
  stop(): void;
}

/** At most this many detections a second: one every 66 ms. */
export const MIN_GAP_MS = 66;
const BUNDLE = "/vendor/mediapipe/vision_bundle.mjs";
const WASM = "/vendor/mediapipe/wasm";
const MODEL = "/vendor/models/pose_landmarker_lite.task";

interface Landmarker {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): { landmarks?: unknown[][] };
  close(): void;
}

function trouble(code: CameraTrouble): Error & { code: CameraTrouble } {
  const e = new Error(`camera: ${code}`) as Error & { code: CameraTrouble };
  e.code = code;
  return e;
}

async function loadLandmarker(): Promise<Landmarker> {
  try {
    // a variable, so that nothing treats this as a module of the page: it is a file this site serves
    const url: string = BUNDLE;
    const mp = (await import(url)) as {
      FilesetResolver: { forVisionTasks(base: string): Promise<unknown> };
      PoseLandmarker: { createFromOptions(vision: unknown, options: unknown): Promise<Landmarker> };
    };
    const vision = await mp.FilesetResolver.forVisionTasks(WASM);
    const make = (delegate: "GPU" | "CPU"): Promise<Landmarker> =>
      mp.PoseLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numPoses: 1 });
    try {
      return await make("GPU");
    } catch {
      return await make("CPU");
    }
  } catch {
    throw trouble("model");
  }
}

/** Open the camera and the model. Throws an error with a `code` (`CameraTrouble`) when either does not work. */
export async function openCamera(): Promise<CameraSource> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") throw trouble("missing");
  // the model first: if it is not there, no camera light comes on for nothing
  const landmarker = await loadLandmarker();
  let stream: MediaStream;
  try {
    // The one use of the camera: video only, no sound, to find joints on this device (see the top of this file).
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  } catch (error) {
    landmarker.close();
    const name = error && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
    throw trouble(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "missing");
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("aria-hidden", "true");
  video.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
  video.srcObject = stream;
  document.body.append(video);

  let stopped = false;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
    video.remove();
    try {
      landmarker.close();
    } catch {
      /* the model was already gone */
    }
  };

  try {
    await video.play();
  } catch {
    stop();
    throw trouble("missing");
  }

  let lastTime = -1;
  let last: unknown[] | null = null;
  let busy = false;
  let lastEnd = -1e9;
  /** The least time between two detections: 15 a second at most, and never less than one detection takes (a slow device falls behind gracefully). */
  let gap = MIN_GAP_MS;
  return {
    latest() {
      if (stopped || video.readyState < 2 || video.videoWidth === 0) return null;
      // skip the frame while a detection is running, while the gap has not passed, and while the video has no new picture
      if (busy || video.currentTime === lastTime) return last;
      const begun = performance.now();
      if (begun - lastEnd < gap) return last;
      lastTime = video.currentTime;
      busy = true;
      try {
        const found = landmarker.detectForVideo(video, begun).landmarks?.[0];
        last = Array.isArray(found) ? found : null;
      } catch {
        last = null;
      } finally {
        busy = false;
        lastEnd = performance.now();
        gap = Math.max(MIN_GAP_MS, lastEnd - begun);
      }
      return last;
    },
    stop,
  };
}
