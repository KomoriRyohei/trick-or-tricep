/**
 * What the address of the hall page asks for (requirements 23.1, 23.35). Pure: the query string comes in as an argument.
 *   /?c=<id>                                           the contest (made by the page when missing)
 *   &role=stage&pose=auto&acc=NN&kind=<kind>&name=     a simulated athlete (a test; marked simulated)
 *   &role=seat&say=<text>&loud=NN&for=<place>          one typed cheer for a place (a test; marked typed)
 *   &me=<id>                                           lets one machine be several people
 */
import { validContest, validToken } from "./contest.ts";
import { isKind, type Kind } from "./kinds.ts";
import { validName } from "./names.ts";

export interface HallParams {
  c: string | null;
  role: "stage" | "seat" | null;
  me: string | null;
  name: string | null;
  kind: Kind;
  simpose: boolean;
  acc: number;
  say: string | null;
  loud: number;
  forPlace: number | null;
}

const num = (v: string | null, fallback: number, min: number, max: number): number => (v === null || !/^\d{1,12}$/.test(v) ? fallback : Math.min(max, Math.max(min, Number(v))));

export function readHallParams(search: string): HallParams {
  const q = new URLSearchParams(search);
  const c = q.get("c");
  const role = q.get("role");
  const me = q.get("me");
  const kind = q.get("kind");
  const say = q.get("say");
  const forRaw = q.get("for");
  const forPlace = forRaw !== null && /^[1-5]$/.test(forRaw) ? Number(forRaw) - 1 : null;
  return {
    c: validContest(c) ? c : null,
    role: role === "stage" || role === "seat" ? role : null,
    me: validToken(me) ? me : null,
    name: validName(q.get("name")),
    kind: isKind(kind) ? kind : "skeleton",
    simpose: q.get("pose") === "auto",
    acc: num(q.get("acc"), 100, 0, 100),
    say: say !== null && say.trim() !== "" ? say.slice(0, 280) : null,
    loud: num(q.get("loud"), 50, 0, 100),
    forPlace,
  };
}
