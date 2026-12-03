import { defineConfig } from "vitest/config";

// Plain Node, no workerd: everything with a decision in it is written so that it does not need the Workers runtime.
export default defineConfig({ test: { include: ["test/**/*.test.ts"], environment: "node" } });
