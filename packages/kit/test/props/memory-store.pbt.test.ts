import { runStoreContract } from "../../src/contract/index.ts";
import { memoryStore } from "../../src/store/memory.ts";

// INV-1 … INV-8 against the in-memory store. The same contract runs against any other BatonStore.
runStoreContract("memoryStore", () => memoryStore());
