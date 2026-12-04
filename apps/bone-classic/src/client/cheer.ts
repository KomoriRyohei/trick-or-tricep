/**
 * One cheer by voice (requirements 23.25): the browser turns the shout into words on the device, and the loudness is measured on the
 * device and kept as one number. Nothing is recorded, kept or uploaded (see privacy.md): `voice.ts` is the only place that opens the
 * microphone, and it feeds an analyser only.
 */
import { loudFrom } from "../shared/loudness.ts";
import { hall } from "../copy/hall.ts";
import { listen, openRoom, prepareSupport, type Support } from "./voice.ts";

const AMBIENT_MS = 800;
const SHOUT_MS = 4000;

export type CheerHeard = { text: string; loud: number } | { problem: "none" | "installing" | "denied" };

/** Listen for one cheer. `say` is told what to show the person at each moment. `finish` ends the shout early. */
export async function hearCheer(say: (text: string) => void, onSupport: (s: Support) => void): Promise<{ heard: Promise<CheerHeard>; finish: () => void }> {
  const support = await prepareSupport();
  onSupport(support);
  if (support.kind === "none") return { heard: Promise.resolve({ problem: "none" }), finish: () => {} };
  if (support.kind === "installing") return { heard: Promise.resolve({ problem: "installing" }), finish: () => {} };
  say(hall.measuring);
  let room;
  try {
    room = await openRoom(AMBIENT_MS);
  } catch {
    return { heard: Promise.resolve({ problem: "denied" }), finish: () => {} };
  }
  room.startShout();
  say(hall.cheering);
  const listening = listen(support, (t) => say(hall.heard(t)));
  let end: () => void = () => {};
  const ended = new Promise<void>((resolve) => (end = resolve));
  const timer = setTimeout(end, SHOUT_MS);
  const heard = ended.then(async (): Promise<CheerHeard> => {
    clearTimeout(timer);
    const text = (await listening.stop()).trim();
    const loud = loudFrom(room.ambient, room.shout);
    // the microphone is stopped as soon as the shout ends
    room.close();
    return { text, loud };
  });
  return { heard, finish: end };
}
