/**
 * The script of the board at /baton. It only reads `<this page's address>/api/status?token=...`; it never writes.
 * The view is `boardView` (board.ts). Everything shown goes in as text, never as markup.
 */
import { boardView, IDLE_MS, pollDue, spanText, type BoardView, type PollState } from "./board.ts";

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

const token = new URLSearchParams(location.search).get("token") || "deploy:web";
// The page is at /baton or /baton/ (or under whatever prefix a host gives it); the API is beside it.
const statusUrl = `${location.pathname.replace(/\/+$/, "")}/api/status?token=${encodeURIComponent(token)}`;

const poll: PollState = { lastRefreshAt: 0, lastInteractionAt: Date.now(), visible: !document.hidden };
let last: { answer: unknown; at: number } | null = null;
let failed = false;
let inflight = false;

function paint(): void {
  const now = Date.now();
  const view: BoardView | null = last ? boardView(last.answer, now - last.at) : null;
  $("token").textContent = token;

  let headline = "Reading the board…";
  let detail = "";
  let alert = false;
  if (view) {
    switch (view.kind) {
      case "held":
        headline = view.holder ?? "";
        detail = view.expired ? "The hold ran out. Whoever takes it next receives it." : "";
        alert = view.expired;
        break;
      case "delivered":
        headline = view.holder ?? "";
        detail = view.expired ? "It was handed over and never taken. The next take receives it." : "Handed over. Waiting for them to take it.";
        alert = view.expired;
        break;
      case "free":
        headline = "Free: nobody holds it";
        detail = view.holder ? `Last held by ${view.holder}. The next take receives it.` : "The next take receives it.";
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
  $("left").textContent = live && view ? (view.expired ? "0 s" : spanText(view.leftMs)) : "–";
  $("ink").style.width = `${live && view ? Math.round(view.fraction * 1000) / 10 : 0}%`;

  const queue = view ? view.queue : [];
  $("queue").replaceChildren(
    ...queue.map((name) => {
      const li = document.createElement("li");
      li.textContent = name;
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
    // An unknown token answers 404 with a JSON body, and that is a board too: free. So the status code is not looked at.
    const response = await fetch(statusUrl, { cache: "no-store" });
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

for (const event of ["pointerdown", "keydown", "touchstart", "scroll"]) {
  window.addEventListener(event, () => (poll.lastInteractionAt = Date.now()), { passive: true });
}
document.addEventListener("visibilitychange", tick);
setInterval(tick, 1000);
tick();
