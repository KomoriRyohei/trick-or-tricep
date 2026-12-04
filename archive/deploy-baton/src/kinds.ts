/**
 * What kind of caller (person, CI job, agent) a name in a token is, as the board shows it. A label learned from verified
 * requests, never read by a decision (Requirement 19.11). No import.
 */

export type Kind = "person" | "ci" | "agent";

export interface KindBook {
  /** Record that `name` was last seen with this kind on this token. */
  note(token: string, name: string, kind: Kind): void;
  /** The kinds known for these names on this token. */
  kindsOf(token: string, names: readonly string[]): Record<string, Kind>;
}

/** In process memory, for the Node server. The Worker's object has its own book over its storage (`apps/edge`). */
export function memoryKindBook(): KindBook {
  const seen = new Map<string, Kind>();
  const key = (token: string, name: string) => `${token}\u0000${name}`;
  return {
    note(token, name, kind) {
      seen.set(key(token, name), kind);
    },
    kindsOf(token, names) {
      const out: Record<string, Kind> = {};
      for (const n of names) {
        const kind = seen.get(key(token, n));
        if (kind !== undefined) out[n] = kind;
      }
      return out;
    },
  };
}
