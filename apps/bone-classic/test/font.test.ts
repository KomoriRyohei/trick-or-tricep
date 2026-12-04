import fc from "fast-check";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBoneHandler } from "../server.ts";

// The page's one web font is served from this origin (requirements 24.9, design H23).
const runs = Number(process.env.PBT_RUNS ?? 50);
const FONT = "fredoka-600-latin.woff2";
const file = join(dirname(fileURLToPath(import.meta.url)), "..", "fonts", FONT);

let base = "";
let close: () => Promise<void> = async () => {};
beforeAll(async () => {
  const server = createServer(createBoneHandler());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
});
afterAll(() => close());

describe("the font on the Node server", () => {
  it("answers 200 font/woff2 with the file's own bytes, cached for a day", async () => {
    const res = await fetch(`${base}/fonts/${FONT}`);
    expect([res.status, res.headers.get("content-type")]).toEqual([200, "font/woff2"]);
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(Buffer.from(await res.arrayBuffer()).equals(readFileSync(file))).toBe(true);
  });

  it("answers 404 for any other name, and for a way out of the folder", async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z0-9-]{1,12}\.woff2$/).filter((n) => n !== FONT), async (name) => {
        expect((await fetch(`${base}/fonts/${name}`)).status).toBe(404);
      }),
      { numRuns: runs },
    );
    for (const p of ["/fonts/%2e%2e/server.ts", "/fonts/..%2fserver.ts", "/fonts/", "/fonts/fredoka-600-latin.woff", `/fonts/${FONT}/x`]) expect((await fetch(base + p)).status, p).toBe(404);
  });

  it("the page asks for the font from the same origin", async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain(`href="/fonts/${FONT}"`);
    expect(html).toContain(`url("/fonts/${FONT}")`);
  });
});
