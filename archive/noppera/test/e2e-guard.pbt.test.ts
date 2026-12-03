import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isLocalBase } from "../e2e/guard.ts";

const runs = Number(process.env.PBT_RUNS ?? 200);
const label = fc.array(fc.constantFrom(..."abcdefgh0123"), { minLength: 1, maxLength: 8 }).map((chars) => chars.join(""));
const port = fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined });
const path = fc.constantFrom("", "/", "/x", "/a/b?c=d");

describe("the end-to-end script refuses a base that is not this machine", () => {
  it("refuses any other host", () => {
    fc.assert(
      fc.property(fc.constantFrom("http", "https"), fc.array(label, { minLength: 1, maxLength: 3 }), fc.constantFrom("com", "dev", "net", "workers.dev"), port, path, (scheme, parts, tld, p, rest) => {
        const host = `${parts.join(".")}.${tld}`;
        expect(isLocalBase(`${scheme}://${host}${p ? `:${p}` : ""}${rest}`)).toBe(false);
      }),
      { numRuns: runs },
    );
  });

  it("refuses look-alikes: a longer host, user-info, a query or a path that only says localhost", () => {
    fc.assert(
      fc.property(label, (x) => {
        for (const bad of [
          `http://localhost.${x}.com`,
          `http://127.0.0.1.${x}.com`,
          `http://${x}.com/localhost`,
          `http://${x}.com/?h=127.0.0.1`,
          `http://localhost@${x}.com`,
          `http://127.0.0.1:80@${x}.com/`,
          `http://${x}localhost`,
          `http://127.0.0.2`,
          `http://0.0.0.0`,
        ]) expect(isLocalBase(bad), bad).toBe(false);
      }),
      { numRuns: runs },
    );
  });

  it("accepts localhost and 127.0.0.1 with any port and path", () => {
    fc.assert(
      fc.property(fc.constantFrom("http", "https"), fc.constantFrom("localhost", "127.0.0.1"), port, path, (scheme, host, p, rest) => {
        expect(isLocalBase(`${scheme}://${host}${p ? `:${p}` : ""}${rest}`)).toBe(true);
      }),
      { numRuns: runs },
    );
  });

  it("refuses what is not a URL, and a URL that is not http", () => {
    expect(isLocalBase("")).toBe(false);
    expect(isLocalBase("localhost:5173")).toBe(false);
    expect(isLocalBase("file://localhost/etc")).toBe(false);
    expect(isLocalBase("not a url")).toBe(false);
  });
});
