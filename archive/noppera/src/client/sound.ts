/**
 * The score as sound, so that the game can be played with the eyes closed.
 * Web Audio only: every sound is made here from oscillators. Nothing is recorded, no microphone is asked for, no sound file is
 * fetched, and nothing leaves the browser. With no Web Audio, or with the switch off, every call does nothing.
 */

export const FREQ_MIN = 220;
export const FREQ_MAX = 880;
export type Timbre = "soft" | "bright";

/**
 * Pure: the pitch and the timbre for a score. 0 to 100 maps to 220 Hz to 880 Hz, two octaves, in equal musical steps.
 * At or above the limit the timbre is "bright" (an octave is added above the sine), so "over the line" can be heard.
 */
export function toneFor(score: number, limit: number): { freq: number; timbre: Timbre } {
  const s = Number.isNaN(score) ? 0 : Math.min(100, Math.max(0, score));
  const freq = Math.min(FREQ_MAX, Math.max(FREQ_MIN, FREQ_MIN * 2 ** ((2 * s) / 100)));
  return { freq, timbre: score >= limit ? "bright" : "soft" };
}

export interface Sound {
  /** False when this browser has no Web Audio. The game then works silently. */
  readonly available: boolean;
  enabled(): boolean;
  setEnabled(on: boolean): void;
  /** Call from a tap or a key press: iOS plays nothing before the first one. Safe to call again and again. */
  unlock(): void;
  /** The continuous tone for the live score. Call it for every new score; it starts the tone the first time. */
  tone(score: number, limit: number): void;
  stopTone(): void;
  /** One countdown beep. `step` is 3, 2 or 1; the last one is higher. */
  beep(step: number): void;
  taken(): void;
  missed(): void;
}

const KEY = "noppera.sound";

type Storing = Pick<Storage, "getItem" | "setItem">;
interface Tone {
  low: OscillatorNode;
  high: OscillatorNode;
  highGain: GainNode;
  master: GainNode;
}

export function createSound(storage?: Storing): Sound {
  const Ctor = (globalThis as unknown as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext }).AudioContext
    ?? (globalThis as unknown as { webkitAudioContext?: new () => AudioContext }).webkitAudioContext;
  let ctx: AudioContext | null = null;
  let tone: Tone | null = null;
  let on = true;
  try {
    on = storage?.getItem(KEY) !== "off";
  } catch {
    /* storage can be blocked; the default is on */
  }

  const context = (): AudioContext | null => {
    if (!Ctor) return null;
    try {
      ctx ??= new Ctor();
    } catch {
      return null;
    }
    return ctx;
  };
  /** The context, only when sound is wanted and the browser lets it play. */
  const ready = (): AudioContext | null => {
    if (!on) return null;
    const c = context();
    return c && c.state === "running" ? c : null;
  };

  /** A short note with a soft attack and a fast fade. */
  const note = (c: AudioContext, freq: number, start: number, length: number, type: OscillatorType, volume: number) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t0 = c.currentTime + start;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + length + 0.05);
  };

  const stopTone = () => {
    if (!tone || !ctx) return;
    const { low, high, master } = tone;
    tone = null;
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      low.stop(ctx.currentTime + 0.2);
      high.stop(ctx.currentTime + 0.2);
    } catch {
      /* already stopped */
    }
  };

  return {
    available: Boolean(Ctor),
    enabled: () => on,
    setEnabled(next) {
      on = next;
      try {
        storage?.setItem(KEY, next ? "on" : "off");
      } catch {
        /* the choice is kept for this page only */
      }
      if (!next) stopTone();
    },
    unlock() {
      const c = context();
      if (!c || c.state === "running") return;
      void c.resume().catch(() => undefined);
      try {
        // A silent one-sample buffer played inside the tap: what iOS wants before it will play anything.
        const source = c.createBufferSource();
        source.buffer = c.createBuffer(1, 1, 22050);
        source.connect(c.destination);
        source.start(0);
      } catch {
        /* nothing to unlock */
      }
    },
    tone(score, limit) {
      const c = ready();
      if (!c) return;
      if (!tone) {
        const master = c.createGain();
        master.gain.value = 0;
        master.connect(c.destination);
        const low = c.createOscillator();
        const high = c.createOscillator();
        const highGain = c.createGain();
        low.type = "sine";
        high.type = "triangle";
        highGain.gain.value = 0;
        low.connect(master);
        high.connect(highGain);
        highGain.connect(master);
        low.start();
        high.start();
        master.gain.setTargetAtTime(0.09, c.currentTime, 0.05);
        tone = { low, high, highGain, master };
      }
      const { freq, timbre } = toneFor(score, limit);
      const now = c.currentTime;
      tone.low.frequency.setTargetAtTime(freq, now, 0.03);
      tone.high.frequency.setTargetAtTime(freq * 2, now, 0.03);
      tone.highGain.gain.setTargetAtTime(timbre === "bright" ? 0.9 : 0, now, 0.03);
    },
    stopTone,
    beep(step) {
      const c = ready();
      if (c) note(c, step <= 1 ? 880 : 660, 0, 0.14, "sine", 0.25);
    },
    taken() {
      const c = ready();
      if (!c) return;
      [523, 659, 784, 1047].forEach((f, i) => note(c, f, i * 0.11, 0.22, "triangle", 0.25));
    },
    missed() {
      const c = ready();
      if (!c) return;
      [330, 220].forEach((f, i) => note(c, f, i * 0.2, 0.3, "sine", 0.25));
    },
  };
}
