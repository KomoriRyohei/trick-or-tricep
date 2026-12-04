/**
 * The page at /baton: a read-only board of one baton, and the commands to try it from a clone.
 * A string with no import and no Node or Workers API, so the Node host and the edge Worker send the same page.
 * Its script is `board-client.ts`, served by each host as `/board/board-client.js`. The page has no button that writes:
 * names are labels, not accounts, and a public take button would let anyone block a deploy.
 */

/** The path of the page's script on both hosts (and of `board.ts`, which it imports). */
export const BOARD_SCRIPT = "/board/board-client.js";
export const BOARD_FILES = ["board", "board-client"] as const;

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** An ink circle on paper, as an inline data: URI, so that no file is requested. No text, no character. The ghost's page has the same. */
export const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23f3eee2'/%3E%3Ccircle cx='16' cy='16' r='10' fill='%231b1915'/%3E%3C/svg%3E";

/** `batonUrl` is this page's own address, with no trailing slash (for example `https://example.test/baton`). */
export function boardPage(batonUrl: string, options: { teams?: boolean } = {}): string {
  const url = escapeHtml(batonUrl);
  // Only when the server has team tokens on (Requirement 22.5): without the option the page is the one it always was.
  // The field only reads: no form, no button. Its script keeps what is typed in a variable for this tab, and clears the field.
  const teamStyle = options.teams
    ? `input{display:block;width:100%;font:14px/1.6 ui-monospace,Menlo,monospace;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--ink);padding:.3rem 0;border-radius:0}\n`
    : "";
  const teamBlock = options.teams
    ? `<section aria-label="Team token">
<h2>Team token</h2>
<p class="small" id="playNote">This is the open playground: anyone can take any name here, and a name is a label. To read your team's baton, enter your team token.</p>
<p class="small mute" id="teamLine" role="status"></p>
<input id="teamToken" type="password" autocomplete="off" spellcheck="false" placeholder="obk_v1.…" aria-label="Team token">
<p class="small mute">Press Enter to use it. It stays in this tab's memory only: not in the address, not stored, gone when you reload. Leave the field empty and press Enter to forget it. The board only reads.</p>
</section>
`
    : "";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Deploy Baton</title>
<link rel="icon" href="${FAVICON}">
<style>
/* The same washi paper, one ink and system serif type as the ghost's page. Nothing here is fetched. Red only for what is refused, queued or stale. */
:root{--paper:#f3eee2;--ink:#1b1915;--mute:#57514a;--red:#9c1f1d;--hair:rgba(27,25,21,.28);--serif:"Iowan Old Style","Palatino","Georgia","Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Songti SC",serif}
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
html{background:var(--paper)}
body{margin:0;color:var(--ink);background-color:var(--paper);background-image:url("data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n' x='0' y='0'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .3 0 0 0 0 .22 .14 0 0 0 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");font:17px/1.75 var(--serif);overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
main{max-width:44rem;margin:0 auto;padding:1.5rem 1rem 4rem}
h1{font:600 clamp(1.3rem,4.4vw,1.75rem)/1.35 var(--serif);letter-spacing:.08em;margin:0 0 1rem;padding-bottom:.6rem;border-bottom:1px solid var(--ink)}
h2{font:600 15px/1.5 var(--serif);letter-spacing:.14em;margin:2rem 0 .4rem;padding-top:.8rem;border-top:1px solid var(--ink)}
p{margin:0 0 1rem}
.mute{color:var(--mute)}
.red{color:var(--red)}
.small{font-size:14px}
.token{margin:0;color:var(--mute);font-size:14px;letter-spacing:.06em}
.holder{font:600 clamp(1.5rem,6vw,2.2rem)/1.35 var(--serif);letter-spacing:.04em;margin:.2rem 0 .2rem}
dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.2rem 1rem;margin:.6rem 0 .4rem}
dt{color:var(--mute);font-size:13px}
dd{margin:0;font-variant-numeric:tabular-nums;font-size:18px}
/* the time left on the hold, as a line of ink that drains */
.ink{height:5px;border-bottom:1px solid var(--hair);margin:0 0 1rem}
.ink i{display:block;height:3px;width:0;background:var(--ink);transition:width 1s linear}
ol{margin:0 0 1rem;padding-left:1.6rem}
ol li{border-top:1px solid var(--hair);padding:4px 0}
ol li::marker{color:var(--red)}
ol li:first-child{border-top:0}
pre{white-space:pre-wrap;word-break:break-word;overflow-x:auto;margin:0 0 1rem;padding:.8rem 0;border-top:1px solid var(--ink);border-bottom:1px solid var(--ink);font:14px/1.6 ui-monospace,Menlo,monospace}
a{color:var(--ink);text-underline-offset:.2em}
footer{margin-top:2.2rem;padding-top:.6rem;border-top:1px solid var(--hair);color:var(--mute);font-size:13px}
${teamStyle}:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
<main><h1>Deploy Baton</h1>
<section aria-label="The baton">
<p class="token" id="token">deploy:web</p>
<p class="holder" id="holder" role="status" aria-live="polite">Reading the board…</p>
<p class="mute small" id="detail"></p>
<dl><div><dt>Fence</dt><dd id="fence">–</dd></div><div><dt>Held for</dt><dd id="held">–</dd></div><div><dt id="leftLabel">Time left</dt><dd id="left">–</dd></div></dl>
<div class="ink" aria-hidden="true"><i id="ink"></i></div>
<h2 style="margin-top:1rem">Queue</h2>
<ol id="queue"></ol>
<p class="mute small" id="noQueue">Nobody is waiting.</p>
<p class="small mute" id="note" role="status"></p>
<p class="small" id="demoNote" hidden>The three callers on this target are simulated: ana (a person), ci:web (a CI job) and kiro-agent (an agent, via MCP) are played by the server, and only the public site runs them. <code>deploy:web</code> is the real one. <a href="?token=deploy:web">Back to deploy:web</a>.</p>
<noscript><p class="small">This board needs JavaScript. Without it, read <a href="${url}/api/status?token=deploy:web&amp;board=1">${url}/api/status?token=deploy:web&amp;board=1</a>.</p></noscript>
</section>
${teamBlock}<p class="mute small">A board only looks. It has no button to take or pass, because a name is a label, not an account. Add <code>?token=deploy:api</code> to the address to look at another target, or <a href="?token=demo:loop">watch a demo target</a>. It reads again every 10 seconds while this tab is open and in use.</p>
<h2>Try it from a clone</h2>
<pre>cd archive/deploy-baton
export BATON_URL=${url}
node bin/baton.ts take deploy:web --as you      # received (fence N)
node bin/baton.ts take deploy:web --as friend   # queued (1)
node bin/baton.ts status deploy:web
node bin/baton.ts pass deploy:web --as you      # to the head of the queue</pre>
<p>An AI agent can hold it too: Kiro's agent takes and releases it through the MCP server (<code>archive/deploy-baton/bin/mcp.ts</code>), the same way as the CLI. A hold ends by itself after 10 minutes.</p>
<footer>One right to deploy per target, built on One Baton Kit. The other sample, the Faceless Ghost, is at <a href="/">/</a>.</footer>
</main>
<script type="module" src="${BOARD_SCRIPT}"></script>
</html>`;
}
