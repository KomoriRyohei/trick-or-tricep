import type { BatonStore } from "./types.ts";

/**
 * `crashBeforeCommit`: throws and writes nothing.
 * `crashAfterCommit`: writes, then throws (the response was lost).
 * `spuriousConflict`: writes nothing and reports a conflict.
 */
export type Fault = "crashBeforeCommit" | "crashAfterCommit" | "spuriousConflict";

export class InjectedCrash extends Error {
  readonly fault: Fault;
  constructor(fault: Fault) {
    super(`injected ${fault}`);
    this.fault = fault;
  }
}

/** Wrap a store so that tests can make its commits fail on purpose. `nextFault` is asked once per commit. */
export function faultyStore(inner: BatonStore, nextFault: () => Fault | null): BatonStore {
  return {
    ...inner,
    async commit(tokenId, plan) {
      const fault = nextFault();
      if (fault === "crashBeforeCommit") throw new InjectedCrash(fault);
      if (fault === "spuriousConflict") return "conflict";
      const result = await inner.commit(tokenId, plan);
      if (fault === "crashAfterCommit") throw new InjectedCrash(fault);
      return result;
    },
  };
}
