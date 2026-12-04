/**
 * The hall (requirements 23): a contest, its five places, its lease and its house entrants. Pure: no clock, no storage, no DOM.
 * The page, the server and the tests make the same entrants from the same arguments.
 */
import { makeContestant, fnv1a, type Contestant } from "./contestant.ts";
import { isKind, KINDS, type Kind } from "./kinds.ts";
import { isBlocked } from "./moderation.ts";
import { seatNumber, validName } from "./names.ts";

export const PLACES = 5;
/** A place whose athlete has sent no heartbeat for this long goes back to the house (23.9). */
export const LEASE_MS = 10_000;
/** Seats and athletes: one request this often in a round, and this often otherwise (23.18). */
export const POLL_ROUND_MS = 1500;
export const POLL_IDLE_MS = 5000;
/** One cheer per seat per this long (23.26). */
export const COOLDOWN_MS = 6000;

/** 4 to 12 lowercase letters and digits (23.1). */
export const validContest = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{4,12}$/.test(v);
export const validPlace = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < PLACES;
/** A participant id or an idempotency key: letters, digits, dash and underscore. No dot: the dot joins a person to a claim. */
export const validToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
/** A new contest id from a random source in [0, 1). Eight characters. */
export function newContestId(random: () => number): string {
  let id = "";
  for (let i = 0; i < 8; i++) id += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length))];
  return id;
}

/** The fence of a place: up on every change of entrant, never otherwise (23.12). `status` is the kit's status of the place's baton. */
export const fenceOf = (version: number, status: string): number => 2 * (Number.isFinite(version) ? Math.max(0, Math.floor(version)) : 0) + (status === "released" ? 1 : 0);

/** True when a held place has had no heartbeat for the lease (23.9). */
export const leaseDue = (held: boolean, lastBeat: number, now: number): boolean => held && now - lastBeat >= LEASE_MS;

/** The cool-down of a seat (23.26): true when a cheer may pass. `last` is the time of the seat's last cheer, or `null`. */
export const cooldownOk = (last: number | null, now: number): boolean => last === null || now - last >= COOLDOWN_MS;

/** "Guest #<n>": the name given to someone who left the field empty or wrote a refused one. Never on the word list. */
export function guestName(id: string): string {
  let n = seatNumber(id);
  for (let i = 0; i < 999 && isBlocked(`Guest #${n}`); i++) n = (n % 999) + 1;
  return `Guest #${n}`;
}
/** `TAG_CAMERA` ("on" by default): only the text "off" switches the camera option off (23.32). */
export const cameraAllowed = (raw: unknown): boolean => !(typeof raw === "string" && raw.trim().toLowerCase() === "off");

/** The idle time after which every poll stops (23.18). */
export const STOP_AFTER_MS = 10 * 60_000;

/**
 * When the page asks again (23.18), in milliseconds, or `null` for "not now". 1,500 in a round, 5,000 otherwise; nothing while the tab is
 * hidden and nothing after 10 minutes without a round or a touch. Pure: `idleMs` is the time since the last touch or round.
 */
export function hallPollMs(input: { hidden: boolean; inRound: boolean; idleMs: number }): number | null {
  if (input.hidden) return null;
  if (!input.inRound && !(Number.isFinite(input.idleMs) && input.idleMs < STOP_AFTER_MS)) return null;
  return input.inRound ? POLL_ROUND_MS : POLL_IDLE_MS;
}

export const nameOf = (raw: unknown, id: string): string => validName(raw) ?? guestName(id);

export interface Entrant {
  /** The costume (quirks, card, prop, kind). Its `number` is the place number, 1 to 5. */
  contestant: Contestant;
  /** True for a house entrant: the game's own costume, labelled on every screen. */
  house: boolean;
  /** What the screens call it: a person's name, or the costume's invented name for the house. */
  name: string;
}

const withNumber = (c: Contestant, place: number): Contestant => ({ ...c, number: place + 1 });

/** The house entrant of a place at a fence (23.11): a function of the contest, the place and the fence only. */
export function houseEntrant(contest: string, place: number, fence: number): Entrant {
  const p = validPlace(place) ? place : 0;
  const f = Math.max(0, Math.floor(Number.isFinite(fence) ? fence : 0));
  const seed = `${contest}|house|${p}|${f}`;
  const kind: Kind = KINDS[(p + fnv1a(seed)) % KINDS.length]!;
  const c = withNumber(makeContestant(contest, p, kind, seed), p);
  return { contestant: c, house: true, name: c.name };
}

/** A person's costume on a place (23.8). The same person in the same kind looks the same wherever they stand; the number is the place. */
export function costumeOf(contest: string, place: number, me: string, kind: Kind, name: string): Entrant {
  const p = validPlace(place) ? place : 0;
  const k: Kind = isKind(kind) ? kind : "skeleton";
  return { contestant: withNumber(makeContestant(contest, p, k, `${contest}|stage|${me}|${k}`), p), house: false, name };
}

export interface Occupant {
  me: string;
  name: string;
  kind: Kind;
}

/** The entrant of a place: the occupant's costume, or the house's. */
export const entrantFor = (contest: string, place: number, fence: number, occ: Occupant | null): Entrant =>
  occ === null ? houseEntrant(contest, place, fence) : costumeOf(contest, place, occ.me, occ.kind, occ.name);

/** The person on a baton holder id `<me>.<key>`, or `null` for the house. */
export function personOf(holder: string): string | null {
  const dot = holder.indexOf(".");
  return dot > 0 ? holder.slice(0, dot) : null;
}
