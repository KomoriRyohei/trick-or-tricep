import { SYSTEM_PROMPT } from "../../src/judge/prompt.ts";

export interface Example {
  text: string;
  /** "none", or the reason the shout is hidden. */
  category: string;
  bite: number;
  form: number;
  fit: number;
  call: boolean;
  comment: string;
}

/** The scored examples of the system prompt, in the compact form `<shout>…</shout>` then `=> none 44/12/8 call true: comment`. */
export function promptExamples(): Example[] {
  return [...SYSTEM_PROMPT.matchAll(/<shout>(.*)<\/shout>\n=> (none|slur|sexual|vulgar|living-person) (\d+)\/(\d+)\/(\d+) call (true|false): (.*)/g)].map((m) => ({
    text: m[1]!,
    category: m[2]!,
    bite: Number(m[3]),
    form: Number(m[4]),
    fit: Number(m[5]),
    call: m[6] === "true",
    comment: m[7]!,
  }));
}
