import { en } from "./en.ts";
import { ja, type Copy } from "./ja.ts";

export type Lang = "ja" | "en";
export type { Copy };
export const copies: Record<Lang, Copy> = { ja, en };

/** `?lang=en` or `?lang=ja` wins; otherwise Japanese for a Japanese browser and English for everything else. */
export function pickLang(search: string, navigatorLanguage: string): Lang {
  const asked = new URLSearchParams(search).get("lang");
  if (asked === "en" || asked === "ja") return asked;
  return /^ja/i.test(navigatorLanguage ?? "") ? "ja" : "en";
}
