import { hasWords, isBlocked } from "../shared/moderation.ts";
import { poseById, POSES } from "../shared/poses.ts";
import { houseComment, houseJudge } from "./house.ts";
import { parseJudgement, type Judgement } from "./parse.ts";
import { buildMessages, clipShout, MAX_TOKENS, SCHEMA, type Message } from "./prompt.ts";

/** The request given to `env.AI.run(model, request)`. */
export interface AiRequest {
  messages: Message[];
  temperature: 0;
  max_tokens: number;
  response_format: { type: "json_schema"; json_schema: typeof SCHEMA };
}

export interface JudgeCache {
  get(key: string): Judgement | undefined;
  put(key: string, value: Judgement): void;
}

/** Keeps the AI inside the free daily allocation. The arena object implements it over its storage. */
export interface JudgeBudget {
  allow(): boolean;
  /** An AI call is about to be made. */
  spent(): void;
  failed(error: unknown): void;
  worked(): void;
}

export interface JudgePorts {
  /** Left out where there is no AI (the Node host): the house judge answers. */
  ai?: (request: AiRequest) => Promise<unknown>;
  cache?: JudgeCache;
  budget?: JudgeBudget;
}

export interface Judged {
  source: "ai" | "house";
  cached: boolean;
  j: Judgement;
}

const ZERO: Judgement = { moderation: "ok", bite: 0, form: 0, fit: 0, comment: "" };

/** Two shouts that differ only in capitals, spacing or punctuation are the same shout for the cache. */
export function cacheKey(text: string, poseId: string): string {
  return `${poseId}|${clipShout(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
}

/**
 * Judge one shout. Never throws and never returns a number outside its caps, whatever the model does:
 * an empty shout and a shout on the word list are not sent anywhere; any failure, any bad answer and a used-up
 * allocation fall back to the house judge. A moderated answer is not cached.
 */
export async function judgeShout(text: string, poseId: string, ports: JudgePorts = {}): Promise<Judged> {
  try {
    if (!hasWords(text)) return { source: "house", cached: false, j: ZERO };
    if (isBlocked(text)) return { source: "house", cached: false, j: { ...ZERO, moderation: "blocked" } };
    const pose = poseById(poseId) ?? POSES[0]!;
    const key = cacheKey(text, pose.id);
    const hit = ports.cache?.get(key);
    if (hit) return { source: "ai", cached: true, j: hit };

    if (ports.ai && (ports.budget?.allow() ?? true)) {
      let raw: unknown;
      let failed = false;
      try {
        ports.budget?.spent();
        raw = await ports.ai({
          messages: buildMessages(text, pose.name),
          temperature: 0,
          max_tokens: MAX_TOKENS,
          response_format: { type: "json_schema", json_schema: SCHEMA },
        });
      } catch (error) {
        failed = true;
        ports.budget?.failed(error);
      }
      const parsed = failed ? null : parseJudgement(raw);
      if (parsed) {
        if (!failed) ports.budget?.worked();
        if (parsed.moderation === "blocked") return { source: "ai", cached: false, j: parsed };
        const comment = parsed.comment === "" || isBlocked(parsed.comment) ? houseComment(parsed.bite) : parsed.comment;
        const j = { ...parsed, comment };
        ports.cache?.put(key, j);
        return { source: "ai", cached: false, j };
      }
    }
    return { source: "house", cached: false, j: houseJudge(text, pose.id) };
  } catch {
    // A port that threw (the cache, the budget): the shout is still judged, by the house.
    try {
      return { source: "house", cached: false, j: houseJudge(text, poseId) };
    } catch {
      return { source: "house", cached: false, j: ZERO };
    }
  }
}
