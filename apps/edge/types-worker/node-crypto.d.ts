// For the Worker typecheck only (tsconfig.worker.json). At run time `nodejs_compat` provides node:crypto; the kit uses
// createHash(...).update(...).digest("hex") and, for caller tokens, createHmac(...) and timingSafeEqual.
// @types/node is not loaded there, because it clashes with workers-types.
declare module "node:crypto" {
  interface Hash {
    update(data: string): Hash;
    digest(encoding: "hex"): string;
  }
  interface Hmac {
    update(data: string): Hmac;
    digest(encoding: "hex"): string;
  }
  export function createHash(algorithm: string): Hash;
  export function createHmac(algorithm: string, key: string): Hmac;
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
}
