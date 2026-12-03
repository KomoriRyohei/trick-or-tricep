import { describe, expect, it } from "vitest";
import { copies, pickLang } from "../src/copy/index.ts";
import { en } from "../src/copy/en.ts";
import { ja } from "../src/copy/ja.ts";
import { ALL_WHO, CITY_IDS, HANDLE_COUNT, handleWho, sampleWho, whoText } from "../src/copy/who.ts";
import { PARTS } from "../src/face/match.ts";

const JAPANESE = /[぀-ゟ゠-ヿ㐀-䶿一-鿿ｦ-ﾟ]/;

/** Every path in a copy tree. An array counts one path per index; a function is a leaf. */
function paths(value: unknown, prefix = ""): string[] {
  if (typeof value === "function" || typeof value === "string") return [prefix];
  return Object.entries(value as object).flatMap(([key, inner]) => paths(inner, prefix ? `${prefix}.${key}` : key));
}

/** Every string a copy can show; a function is called with typical arguments. */
function texts(value: unknown, prefix = ""): [path: string, text: string][] {
  if (typeof value === "string") return [[prefix, value]];
  if (typeof value === "function") {
    const args = [[3, 41, 2], ["x", 41, 2], [41, 2], [true], [2], ["the eyes", "the mouth"], ["Someone", 41, 2], [false]];
    const out: [string, string][] = [];
    for (const a of args) {
      try {
        const text = (value as (...x: unknown[]) => unknown)(...a);
        if (typeof text === "string") out.push([prefix, text]);
      } catch {
        /* an argument shape that this function does not take */
      }
    }
    return out;
  }
  return Object.entries(value as object).flatMap(([key, inner]) => texts(inner, prefix ? `${prefix}.${key}` : key));
}

describe("copy", () => {
  it("ja and en have the same keys, nested ones included", () => {
    expect(new Set(paths(en))).toEqual(new Set(paths(ja)));
    expect(paths(en).length).toBeGreaterThan(80);
  });

  it("every function takes the same number of arguments in both languages", () => {
    const arity = (tree: unknown, prefix = ""): [string, number][] =>
      typeof tree === "function" ? [[prefix, tree.length]] : typeof tree === "string" ? [] : Object.entries(tree as object).flatMap(([k, v]) => arity(v, prefix ? `${prefix}.${k}` : k));
    expect(arity(en)).toEqual(arity(ja));
  });

  it("has a word for every part of the face", () => {
    for (const part of PARTS) {
      expect(en.parts[part]).toBeTruthy();
      expect(ja.parts[part]).toBeTruthy();
    }
  });

  it("shows no Japanese character anywhere in English", () => {
    const shown = texts(en);
    expect(shown.length).toBeGreaterThan(100);
    for (const [path, text] of shown) expect(text, path).not.toMatch(JAPANESE);
    // The Japanese copy really is Japanese, so the check above can fail.
    expect(texts(ja).filter(([, text]) => JAPANESE.test(text)).length).toBeGreaterThan(80);
  });

  it("has no empty text apart from the one empty sub line", () => {
    for (const [path, text] of texts(en)) if (path !== "judge.holderSub") expect(text.trim(), path).not.toBe("");
  });
});

describe("names", () => {
  it("every code the server can write becomes words in both languages", () => {
    for (const code of ALL_WHO) {
      for (const lang of ["ja", "en"] as const) {
        const text = whoText(copies[lang].names, code);
        expect(text, `${lang} ${code}`).not.toBe("");
        expect(text, `${lang} ${code}`).not.toBe(code);
        expect(text, `${lang} ${code}`).not.toBe(copies[lang].names.someone);
      }
      expect(whoText(en.names, code)).not.toMatch(JAPANESE);
    }
  });

  it("has a handle and a city for every code the server builds", () => {
    expect(en.names.handles).toHaveLength(HANDLE_COUNT);
    expect(ja.names.handles).toHaveLength(HANDLE_COUNT);
    for (const city of CITY_IDS) {
      expect(en.names.cities[city]).toBeTruthy();
      expect(ja.names.cities[city]).toBeTruthy();
    }
    expect(handleWho("anyone")).toMatch(/^handle:\d$/);
    expect(handleWho("anyone")).toBe(handleWho("anyone"));
    expect(ALL_WHO).toContain(handleWho("judge"));
    expect(ALL_WHO).toContain(sampleWho("seoul", 3));
  });

  it("reads a missing or unknown code as someone", () => {
    expect(whoText(en.names, null)).toBe("Someone");
    expect(whoText(en.names, "handle:99")).toBe("Someone");
    expect(whoText(ja.names, "garbage")).toBe("誰か");
  });
});

describe("language choice", () => {
  it("?lang wins over the browser", () => {
    expect(pickLang("?lang=en", "ja-JP")).toBe("en");
    expect(pickLang("?me=a&lang=ja", "en-US")).toBe("ja");
  });
  it("otherwise Japanese for a Japanese browser and English for the rest", () => {
    expect(pickLang("", "ja")).toBe("ja");
    expect(pickLang("", "ja-JP")).toBe("ja");
    expect(pickLang("", "en-US")).toBe("en");
    expect(pickLang("", "pt-BR")).toBe("en");
    expect(pickLang("?lang=fr", "")).toBe("en");
  });
});
