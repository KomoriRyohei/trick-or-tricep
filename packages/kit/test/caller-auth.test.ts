import { describe, expect, it } from "vitest";
import { createCallerAuth, inspectToken, parseSecretList } from "../src/auth/token.ts";
import { mayTouch, participantOf, scopedTokenId, splitScopedTokenId } from "../src/auth/caller.ts";

const SECRET = "0123456789abcdef0123";
const auth = createCallerAuth({ secrets: [SECRET], now: () => 1_000 });

describe("caller tokens: examples", () => {
  it("has the prefix, the version, three parts, and claims that decode to what was issued", () => {
    const token = auth.issue({ team: "acme", name: "ana", kind: "person", scope: ["deploy:"], expiresAt: 5_000 });
    expect(token).toMatch(/^obk_v1\.[A-Za-z0-9_-]+\.[0-9a-f]{64}$/);
    const json = Buffer.from(token.split(".")[1]!, "base64url").toString("utf8");
    expect(JSON.parse(json)).toEqual({ team: "acme", name: "ana", kind: "person", expiresAt: 5_000, scope: ["deploy:"] });
  });

  it("issue throws for each invalid field, and nothing is made", () => {
    const ok = { team: "acme", name: "ana", kind: "person" as const };
    expect(() => auth.issue({ ...ok, team: "Acme" })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, team: "a/b" })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, name: "a b" })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, kind: "robot" as never })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, expiresAt: -1 })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, expiresAt: 1.5 })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, scope: [] })).toThrow(TypeError);
    expect(() => auth.issue({ ...ok, scope: ["a b"] })).toThrow(TypeError);
  });

  it("createCallerAuth throws for no secret and for a short one", () => {
    expect(() => createCallerAuth({ secrets: [] })).toThrow(TypeError);
    expect(() => createCallerAuth({ secrets: ["x".repeat(15)] })).toThrow(TypeError);
    expect(() => createCallerAuth({ secrets: ["x".repeat(16)] })).not.toThrow();
  });

  it("inspectToken reads the claims of a token signed by a secret it does not have, and says nothing about the signature", () => {
    const other = createCallerAuth({ secrets: ["another-secret-0123456789"], now: () => 0 });
    const token = other.issue({ team: "acme", name: "kiro-agent", kind: "agent" });
    expect(inspectToken(token)).toEqual({ ok: true, claims: { team: "acme", name: "kiro-agent", kind: "agent" } });
    expect(auth.verify(token)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("a version other than v1 is unsupported-version, and other shapes are malformed", () => {
    const token = auth.issue({ team: "acme", name: "ana", kind: "ci" });
    expect(auth.verify(token.replace("obk_v1.", "obk_v2."))).toEqual({ ok: false, reason: "unsupported-version" });
    expect(auth.verify("")).toEqual({ ok: false, reason: "malformed" });
    expect(auth.verify(token.toUpperCase())).toEqual({ ok: false, reason: "malformed" });
    expect(auth.verify(`${token} `)).toEqual({ ok: false, reason: "malformed" });
    expect(auth.verify(null)).toEqual({ ok: false, reason: "malformed" });
  });

  it("parseSecretList trims, drops empty parts, and gives [] for nothing", () => {
    expect(parseSecretList(" a ,b,, c ,")).toEqual(["a", "b", "c"]);
    expect(parseSecretList(undefined)).toEqual([]);
    expect(parseSecretList(null)).toEqual([]);
    expect(parseSecretList("")).toEqual([]);
  });

  it("participantOf, scopedTokenId, splitScopedTokenId, mayTouch", () => {
    expect(participantOf({ team: "acme", name: "ana" })).toBe("acme/ana");
    expect(scopedTokenId("acme", "deploy:web")).toBe("acme/deploy:web");
    expect(splitScopedTokenId("acme/deploy:web")).toEqual({ team: "acme", tokenId: "deploy:web" });
    expect(splitScopedTokenId("deploy:web")).toBeNull();
    expect(splitScopedTokenId("/x")).toBeNull();
    expect(mayTouch({ scope: ["deploy:"] }, "deploy:web")).toBe(true);
    expect(mayTouch({ scope: ["deploy:"] }, "release:web")).toBe(false);
    expect(mayTouch({}, "anything")).toBe(true);
  });
});
