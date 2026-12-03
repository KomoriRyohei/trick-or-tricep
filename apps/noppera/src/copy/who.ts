import type { Copy } from "./ja.ts";

/**
 * Names are stored as language-independent codes and turned into words only on screen.
 *   seed                the first holder
 *   handle:N            a player, picked by id from a fixed list (nobody types a name)
 *   sample:CITY:N       a sample visitor of the demo
 */
export const SEED_WHO = "seed";
export const HANDLE_COUNT = 10;
export const CITY_IDS = ["nairobi", "lisbon", "toronto", "seoul"] as const;
export type CityId = (typeof CITY_IDS)[number];

export const handleWho = (id: string): string => `handle:${[...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7) % HANDLE_COUNT}`;
export const sampleWho = (city: CityId, handle: number): string => `sample:${city}:${handle}`;

/** Every code the server can write. */
export const ALL_WHO: string[] = [
  SEED_WHO,
  ...Array.from({ length: HANDLE_COUNT }, (_, n) => `handle:${n}`),
  ...CITY_IDS.flatMap((city) => Array.from({ length: HANDLE_COUNT }, (_, n) => sampleWho(city, n))),
];

/** The words for a code. An unknown or missing code reads as "someone". */
export function whoText(names: Copy["names"], code: string | null): string {
  if (code === SEED_WHO) return names.seed;
  const handle = /^handle:(\d+)$/.exec(code ?? "");
  if (handle && names.handles[Number(handle[1])]) return names.anon(names.handles[Number(handle[1])]!);
  const sample = /^sample:([a-z]+):(\d+)$/.exec(code ?? "");
  if (sample && names.cities[sample[1]!] && names.handles[Number(sample[2])]) return names.inCity(names.handles[Number(sample[2])]!, names.cities[sample[1]!]!);
  return names.someone;
}
