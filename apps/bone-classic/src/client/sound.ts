/**
 * The page's sounds, all generated with Web Audio oscillators (requirements 18.14 to 18.16). No audio file is fetched, nothing
 * is recorded or kept. Nothing sounds before the visitor's first tap (the context is made in a gesture handler), the switch is
 * remembered, and nothing sounds while the microphone is open, so the page cannot add to the loudness it measures.
 */
export interface Sound {
  /** Whether the switch is on (not whether anything is sounding). */
  on(): boolean;
  setOn(on: boolean): void;
  /** Call from a tap or key press. Makes and resumes the context. */
  unlock(): void;
  /** The microphone is open: stay silent. */
  setMicOpen(open: boolean): void;
  /** A dry bone click (a pose snap). */
  click(): void;
  /** A note of the rib xylophone. */
  note(freq: number): void;
  /** A jaw clack. */
  clack(): void;
  /**
   * Say a line with the browser's speech synthesis (the entry of a contestant, requirements 19.12). It speaks only when a click
   * would sound: after the first tap, with the switch on, the microphone closed, the tab seen. Never required by the game.
   */
  speak(text: string): void;
  /** Stop speaking (a skip, the microphone opening, the switch off). */
  hush(): void;
}

const KEY = "bone.sound";

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let on = true;
  let micOpen = false;
  let hum: { stop(): void } | null = null;
  try {
    on = localStorage.getItem(KEY) !== "off";
  } catch {
    /* no storage: the default is on, after the first tap */
  }

  const live = (): AudioContext | null => (ctx && on && !micOpen && !document.hidden && ctx.state === "running" ? ctx : null);

  /** One blip: a short oscillator with a pitch drop and an exponential fade. */
  function blip(c: AudioContext, type: OscillatorType, from: number, to: number, ms: number, gain: number, delay = 0): void {
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + ms / 1000);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.02);
  }

  /** The light box's hum: two low sines with a slow wobble. It runs only while sound may be heard. */
  function startHum(c: AudioContext): { stop(): void } {
    const master = c.createGain();
    master.gain.value = 0.0001;
    master.gain.exponentialRampToValueAtTime(0.012, c.currentTime + 1.2);
    master.connect(c.destination);
    const a = c.createOscillator();
    const b = c.createOscillator();
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    a.frequency.value = 50;
    b.frequency.value = 100.6;
    lfo.frequency.value = 0.7;
    lfoGain.gain.value = 0.004;
    lfo.connect(lfoGain).connect(master.gain);
    a.connect(master);
    b.connect(master);
    for (const o of [a, b, lfo]) o.start();
    return {
      stop() {
        const t = c.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        for (const o of [a, b, lfo]) o.stop(t + 0.3);
      },
    };
  }

  function settle(): void {
    const c = live();
    if (c && !hum) {
      try {
        hum = startHum(c);
      } catch {
        /* no hum */
      }
    } else if (!c && hum) {
      try {
        hum.stop();
      } catch {
        /* already stopped */
      }
      hum = null;
    }
  }
  document.addEventListener("visibilitychange", settle);

  const hushSpeech = (): void => {
    try {
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    } catch {
      /* no speech in this browser */
    }
  };

  const guard = (fn: (c: AudioContext) => void): void => {
    const c = live();
    if (!c) return;
    try {
      fn(c);
    } catch {
      /* sound is decoration: never break the page */
    }
  };

  return {
    on: () => on,
    setOn(value) {
      on = value;
      if (!value) hushSpeech();
      try {
        localStorage.setItem(KEY, value ? "on" : "off");
      } catch {
        /* ignore */
      }
      settle();
    },
    unlock() {
      try {
        if (!ctx) {
          const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) return;
          ctx = new AudioCtx();
        }
        if (ctx.state !== "running") void ctx.resume().then(settle, () => {});
        else settle();
      } catch {
        /* no sound in this browser */
      }
    },
    setMicOpen(open) {
      micOpen = open;
      if (open) hushSpeech();
      settle();
    },
    speak(text) {
      if (!live() || typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") return;
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 0.9;
        u.volume = 0.8;
        speechSynthesis.speak(u);
      } catch {
        /* speech is decoration: never break the page */
      }
    },
    hush: hushSpeech,
    click() {
      guard((c) => {
        blip(c, "square", 2100, 500, 28, 0.05);
        blip(c, "triangle", 260, 110, 70, 0.09);
      });
    },
    note(freq) {
      guard((c) => {
        blip(c, "sine", freq, freq * 0.995, 420, 0.13);
        blip(c, "sine", freq * 3.9, freq * 3.9, 90, 0.025);
      });
    },
    clack() {
      guard((c) => {
        blip(c, "square", 900, 320, 30, 0.045);
        blip(c, "square", 760, 300, 30, 0.04, 0.07);
      });
    },
  };
}
