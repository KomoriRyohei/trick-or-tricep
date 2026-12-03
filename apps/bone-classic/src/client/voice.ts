/**
 * The page's ears. Two things happen on the device, and nothing is recorded:
 *
 *  1. Web Audio measures how loud the room and the shout are. The analyser gives frames of level; only a NUMBER leaves
 *     (see shared/loudness.ts). Nothing records the sound, no sample is kept, nothing is uploaded.
 *  2. The browser's speech recognition turns the voice into words. Where the browser can do it on the device
 *     (`processLocally`), the page requires that. Where it cannot, the browser's own recognition is used, and the page says,
 *     before the first use, that the browser itself may send audio to its maker. This site never receives audio.
 */
export type Support =
  /** On-device recognition is available and required. */
  | { kind: "local" }
  /** The browser's recognition, which may be done by its maker's servers. */
  | { kind: "cloud" }
  /** On-device recognition exists but its language pack is not installed yet: `install` was started. */
  | { kind: "installing" }
  /** No speech recognition in this browser. */
  | { kind: "none" };

interface RecognitionResult {
  0: { transcript: string };
  length: number;
}
interface RecognitionEvent {
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (options: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
}

const LANGS = ["en-US"];
const recognitionClass = (): RecognitionClass | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** What this browser can do. Called on a press, so that an install can start. */
export async function prepareSupport(): Promise<Support> {
  const Rec = recognitionClass();
  if (!Rec) return { kind: "none" };
  if (typeof Rec.available !== "function") return { kind: "cloud" };
  let availability = "unavailable";
  try {
    availability = await Rec.available({ langs: LANGS, processLocally: true });
  } catch {
    return { kind: "cloud" };
  }
  if (availability === "available") return { kind: "local" };
  if ((availability === "downloadable" || availability === "downloading") && typeof Rec.install === "function") {
    void Rec.install({ langs: LANGS, processLocally: true }).catch(() => {});
    return { kind: "installing" };
  }
  return { kind: "cloud" };
}

/** Is there any recognition at all (a quick check for the first screen, with no side effect). */
export const hasRecognition = (): boolean => recognitionClass() !== undefined;

/** The ambient level and the shout's frames. The frames are numbers from 0 to 1; nothing else is kept. */
export interface Room {
  ambient: number[];
  shout: number[];
  /** The latest level, for the live loudness line. */
  level(): number;
  /** Frames from now on belong to the shout. */
  startShout(): void;
  close(): void;
}

const FRAME_MS = 50;

/**
 * Open the microphone and measure the room for `ambientMs`. This is the one place `getUserMedia` is used, and it asks for
 * AUDIO ONLY to feed an AnalyserNode: the samples are reduced to one level per frame, and the stream is stopped by `close()`.
 */
export async function openRoom(ambientMs: number): Promise<Room> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioCtx();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  const room: Room = {
    ambient: [],
    shout: [],
    level: () => last,
    startShout: () => {
      phase = "shout";
    },
    close: () => {
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
      void context.close().catch(() => {});
    },
  };
  let phase: "ambient" | "shout" = "ambient";
  let last = 0;
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (const v of samples) {
      const x = (v - 128) / 128;
      sum += x * x;
    }
    last = Math.sqrt(sum / samples.length);
    (phase === "ambient" ? room.ambient : room.shout).push(last);
  }, FRAME_MS);
  await new Promise((resolve) => setTimeout(resolve, ambientMs));
  return room;
}

export interface Listening {
  /** Stop listening and give what was heard, waiting a moment for the last words. */
  stop(): Promise<string>;
  /** What has been heard so far (interim words too). */
  text(): string;
}

/** Start the browser's recognition. `support` decides whether on-device processing is required. */
export function listen(support: Support, onText: (text: string) => void): Listening {
  const Rec = recognitionClass();
  let heard = "";
  let ended: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    ended = resolve;
  });
  if (!Rec) {
    ended();
    return { stop: async () => "", text: () => "" };
  }
  const rec = new Rec();
  rec.lang = LANGS[0]!;
  rec.continuous = true;
  rec.interimResults = true;
  if (support.kind === "local") rec.processLocally = true;
  rec.onresult = (e) => {
    let text = "";
    for (let i = 0; i < e.results.length; i++) text += e.results[i]![0].transcript + " ";
    heard = text.trim();
    onText(heard);
  };
  rec.onend = () => ended();
  rec.onerror = () => ended();
  try {
    rec.start();
  } catch {
    ended();
  }
  return {
    text: () => heard,
    stop: async () => {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
      await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 450))]);
      return heard;
    },
  };
}
