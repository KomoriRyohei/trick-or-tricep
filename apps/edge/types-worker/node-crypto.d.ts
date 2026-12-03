// For the Worker typecheck only (tsconfig.worker.json). At run time `nodejs_compat` provides node:crypto; the kit uses
// just createHash(...).update(...).digest("hex"). @types/node is not loaded there, because it clashes with workers-types.
declare module "node:crypto" {
  interface Hash {
    update(data: string): Hash;
    digest(encoding: "hex"): string;
  }
  export function createHash(algorithm: string): Hash;
}
