/**
 * The script of the board at /baton. It only reads `<this page's address>/api/status?token=...`; it never writes.
 * The view is `boardView` (board.ts). Everything shown goes in as text, never as markup.
 */
import { boardView, DEMO_TOKEN, demoLabel, IDLE_MS, pollDue, spanText, withKind, type BoardView, type CallerKindName, type PollState } from "./board.ts";

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

const token = new URLSearchParams(location.search).get("token") || "deploy:web";
// The page is at /baton or /baton/ (or under whatever prefix a host gives it); the API is beside it.
// `board=1`: a token nobody has taken yet is answered 200 "free" instead of 404, so the console shows no failed request.
const statusUrl = `${location.pathname.replace(/\/+$/, "")}/api/status?token=${encodeURIComponent(token)}&board=1`;
// On the demo target the three names are shown with what they play; on any other target a name is shown as it is.
const isDemo = token === DEMO_TOKEN;
// With a team token the server says what kind of caller each name is: shown in words after the name.
let kindsNow: Record<string, CallerKindName> = {};
const show = (name: string): string => (isDemo ? demoLabel(name) : withKind(name, kindsNow));

// The team token (Requirement 22): only here, in this variable, for this tab. Not in the address, not in storage, not in a cookie.
// The field exists only when the server has team tokens on (the page then has it).
let teamToken = "";
const tokenField = document.getElementById("teamToken") as HTMLInputElement | null;

const poll: PollState = { lastRefreshAt: 0, lastInteractionAt: Date.now(), visible: !document.hidden };
let last: { answer: unknown; at: number } | null = null;
let failed = false;
let inflight = false;

function paint(): void {
  const now = Date.now();
  const view: BoardView | null = last ? boardView(last.answer, now - last.at) : null;
  $("token").textContent = token;
  $("demoNote").hidden = !isDemo;
  kindsNow = view ? view.kinds : {};
  if (tokenField) {
    // The team the server answered for, or the open playground when no token is in use.
    const teamLine = document.getElementById("teamLine");
    const playNote = document.getElementById("playNote");
    if (teamLine) teamLine.textContent = view && view.team ? `Team: ${view.team}` : teamToken ? "Team: (waiting for the server)" : "";
    if (playNote) playNote.hidden = teamToken !== "";
  }

  let headline = "Reading the board…";
  let detail = "";
  let alert = false;
  if (view && view.denied) {
    headline = "Token not accepted";
    detail = `The server said: ${view.denied}. Enter the token again, or leave the field empty to read the open playground.`;
    alert = true;
  } else if (view) {
    switch (view.kind) {
      case "held":
        headline = show(view.holder ?? "");
        detail = view.expired ? "The hold ran out. Whoever takes it next receives it." : "";
        alert = view.expired;
        break;
      case "delivered":
        headline = show(view.holder ?? "");
        detail = view.expired ? "It was handed over and never taken. The next take receives it." : "Handed over. Waiting for them to take it.";
        alert = view.expired;
        break;
      case "free":
        headline = "Free: nobody holds it";
        detail = view.holder ? `Last held by ${show(view.holder)}. The next take receives it.` : "The next take receives it.";
        break;
      case "invalid":
        headline = "Not a token";
        detail = "A token id is letters, digits and . _ : / - (up to 200).";
        alert = true;
        break;
      case "unreadable":
        headline = "Unreadable answer";
        detail = "The server answered something this page does not know.";
        alert = true;
        break;
    }
  }
  $("holder").textContent = headline;
  $("detail").textContent = detail;
  $("detail").className = alert ? "red" : "mute";

  const live = view !== null && (view.kind === "held" || view.kind === "delivered");
  $("fence").textContent = view && view.fence !== null ? String(view.fence) : "–";
  $("held").textContent = live && view ? spanText(view.heldMs) : "–";
  // A delivered baton has its own clock: the time left for the named holder to take it, not the hold (which starts when they take it).
  $("leftLabel").textContent = view && view.kind === "delivered" ? "To be taken within" : "Time left";
  $("left").textContent = live && view ? (view.expired ? "0 s" : spanText(view.leftMs)) : "–";
  $("ink").style.width = `${live && view ? Math.round(view.fraction * 1000) / 10 : 0}%`;

  const queue = view ? view.queue : [];
  $("queue").replaceChildren(
    ...queue.map((name) => {
      const li = document.createElement("li");
      li.textContent = show(name);
      return li;
    }),
  );
  $("noQueue").hidden = queue.length > 0;

  const idle = now - poll.lastInteractionAt >= IDLE_MS;
  const note = failed ? "Cannot reach the server. This is the last answer it gave." : idle ? "Paused after 10 minutes without a touch. Touch the page to read it again." : "";
  $("note").textContent = note;
  $("note").className = failed ? "red" : "mute";
}

async function refresh(): Promise<void> {
  if (inflight) return;
  inflight = true;
  poll.lastRefreshAt = Date.now();
  try {
    // With board=1 an unknown token answers 200 free. The status code is still not looked at: any JSON body is a board (a 400 is "Not a token").
    // The token goes only on this request, to this page's own origin, as the Authorization header.
    const response = await fetch(statusUrl, { cache: "no-store", ...(teamToken ? { headers: { authorization: `Bearer ${teamToken}` } } : {}) });
    last = { answer: await response.json(), at: Date.now() };
    failed = false;
  } catch {
    failed = true;
  } finally {
    inflight = false;
  }
  paint();
}

function tick(): void {
  poll.visible = !document.hidden;
  if (!poll.visible) return;
  if (pollDue(poll, Date.now())) void refresh();
  else paint();
}

if (tokenField) {
  // Enter, or leaving the field, uses what was typed and clears the field. An empty field forgets the token.
  tokenField.addEventListener("change", () => {
    teamToken = tokenField.value.trim();
    tokenField.value = "";
    last = null;
    poll.lastRefreshAt = 0;
    void refresh();
  });
}

for (const event of ["pointerdown", "keydown", "touchstart", "scroll"]) {
  window.addEventListener(event, () => (poll.lastInteractionAt = Date.now()), { passive: true });
}
document.addEventListener("visibilitychange", tick);
setInterval(tick, 1000);
tick();
