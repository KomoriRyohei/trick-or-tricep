import { matchScore, strength } from "../face/match.ts";
import { channels, decodePose, encodePose, medianPose, toPose, type RawFace } from "../face/pose.ts";
import { averageFace, startCamera, type Camera } from "./camera.ts";
import { createMask } from "./mask.ts";

interface State {
  rev: number;
  isHolder: boolean;
  face: string | null;
  fails: number;
  holders: number;
  points: number;
  threshold: number;
  minStrength: number;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Who am I: a random id kept in this browser. `?me=b` lets one Mac play two people in two tabs.
const params = new URLSearchParams(location.search);
const me = params.get("me") ?? (localStorage.noppera ??= crypto.randomUUID());

const drawGhost = createMask($("ghost") as unknown as SVGSVGElement);
const drawMe = createMask($("me") as unknown as SVGSVGElement);

drawMe(null);

let state: State;
let target: Uint8Array | null = null;
let camera: Camera | null = null;
let rest: RawFace | null = null;
let recent: Uint8Array[] = [];
let mode: "look" | "imitate" | "lend" | "holder" = "look";
let busy = false;
let run = 0;

const say = (message: string, sub = "", tone: "" | "red" | "ok" = "") => {
  $("msg").textContent = message;
  $("msg").className = "msg " + tone;
  $("sub").textContent = sub;
};

function buttons(...list: [label: string, action: () => void, main?: boolean][]) {
  const box = $("controls");
  box.innerHTML = "";
  for (const [label, action, main] of list) {
    const b = document.createElement("button");
    b.textContent = label;
    if (main) b.className = "main";
    b.disabled = busy;
    b.onclick = action;
    box.append(b);
  }
}

function gauge(value: number, limit: number, max: number, note: string) {
  $("gauge").hidden = false;
  $("score").textContent = String(Math.round(value));
  $("scoreNote").textContent = note;
  $("bar").style.width = `${Math.min(100, (value / max) * 100)}%`;
  $("bar").className = value >= limit ? "over" : "";
  $("line").style.left = `${(limit / max) * 100}%`;
}

async function call<T>(path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, data: (await res.json()) as T };
}

async function refresh() {
  state = (await call<State>(`/api/state?me=${encodeURIComponent(me)}`)).data;
  target = decodePose(state.face);
  $("world").innerHTML = "";
  $("world").append(`世界に1体 ・ ${state.holders}人目の顔 ・ この顔の真似に失敗した人 `, Object.assign(document.createElement("b"), { textContent: `${state.fails}人` }), ` ・ あなたの点 ${state.points}`);
  drawGhost(target ? channels(target) : null);
  $("ghostCap").textContent = target ? (state.isHolder ? "のっぺらぼう（あなたの顔）" : "のっぺらぼう（誰かの変顔）") : "のっぺらぼう（まだ顔がない）";
}

function stopCamera() {
  run++;
  camera?.stop();
  camera = null;
  recent = [];
  $("meBox").hidden = true;
}

/** Turn the camera on and, the first time, take the resting face. Returns false if there is no camera or no face. */
async function openCamera(): Promise<boolean> {
  busy = true;
  buttons();
  say("カメラを準備しています", "映像は表示も保存もしません。顔の動きの数字だけを使います");
  try {
    camera = await startCamera($<HTMLVideoElement>("cam"));
  } catch (error) {
    busy = false;
    say((error as Error)?.name === "NotAllowedError" ? "カメラが許可されませんでした" : "カメラか顔の読み取りが使えませんでした", String((error as Error)?.message ?? ""), "red");
    return false;
  }
  for (let i = 0; i < 60 && !camera.read(); i++) await wait(66);
  // For checking the flow with a still picture as the camera: `?rest=zero` measures from an empty face instead of the person's own.
  if (params.get("rest") === "zero") rest = { shapes: {}, yaw: 0, pitch: 0, roll: 0 };
  if (!rest) {
    say("まず真顔で、正面を見てください", "あなたのふだんの顔を1秒だけ測ります。ここからの動きを比べます");
    await wait(700);
    const frames: RawFace[] = [];
    for (let i = 0; i < 15; i++) {
      const face = camera?.read();
      if (face) frames.push(face);
      await wait(66);
    }
    if (frames.length < 6) {
      stopCamera();
      busy = false;
      say("顔が見つかりませんでした", "明るい所で、正面から映るようにしてもう一度", "red");
      return false;
    }
    rest = averageFace(frames);
  }
  busy = false;
  $("meBox").hidden = false;
  return true;
}

/** While the camera is on: draw my own mask and keep the last few poses. */
function live(onPose: (pose: Uint8Array) => void) {
  const mine = ++run;
  const tick = () => {
    if (mine !== run || !camera) return;
    const face = camera.read();
    if (face && rest) {
      const pose = toPose(face, rest);
      recent.push(pose);
      if (recent.length > 8) recent.shift();
      drawMe(channels(pose));
      onPose(pose);
      debug(pose);
    }
    requestAnimationFrame(tick);
  };
  tick();
}

async function countdown(text: string): Promise<Uint8Array | null> {
  busy = true;
  buttons();
  for (const n of [3, 2, 1]) {
    say(String(n), text);
    await wait(700);
  }
  busy = false;
  return recent.length >= 3 ? medianPose(recent) : null;
}

function debug(pose: Uint8Array) {
  const top = (p: Uint8Array) => Object.entries(channels(p)).filter(([, v]) => v > 0.15).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(2)}`).join("  ");
  $("debug").textContent = `me ${me}  tracker ${camera?.delegate ?? "-"}\nお題  ${target ? top(target) : "-"}\nあなた ${top(pose)}\n強さ ${strength(pose).toFixed(2)}`;
}

/* ---------- the four screens ---------- */

async function look() {
  stopCamera();
  mode = "look";
  $("gauge").hidden = true;
  await refresh();
  if (state.isHolder && !target) return lend();
  if (state.isHolder) return holder();
  if (!target) {
    say("のっぺらぼうは、いま顔がありません", "奪い取った誰かが、自分の変顔を作っているところです。少し待ってください");
    buttons(["もう一度見る", look]);
    return;
  }
  say("この顔を真似できたら、のっぺらぼうを奪えます", `一致度が ${state.threshold} 以上で成功。失敗すると、この顔の持ち主に1点入ります`);
  buttons(["真似する（カメラ）", imitate, true], ["もう一度見る", look]);
}

async function imitate() {
  if (!target || !(await openCamera())) return buttons(["もう一度", look, true]);
  mode = "imitate";
  const goal = target;
  say("同じ顔を作ってください", "左がお題、右があなた。そろったら「これで勝負」");
  live((pose) => gauge(matchScore(goal, pose), state.threshold, 100, `/ 100（${state.threshold} 以上で成功）`));
  buttons(["これで勝負", judge, true], ["真顔を測り直す", () => { rest = null; stopCamera(); void imitate(); }], ["やめる", look]);
}

async function judge() {
  const pose = await countdown("そのまま");
  stopCamera();
  if (!pose) {
    say("顔が見つかりませんでした", "もう一度どうぞ", "red");
    return buttons(["もう一度", imitate, true]);
  }
  const { status, data } = await call<{ score?: number; passed?: boolean; error?: string }>("/api/attempt", { me, pose: encodePose(pose), key: crypto.randomUUID() });
  if (status !== 200 || data.score === undefined) {
    say("先を越されました", "のっぺらぼうは、もう別の誰かの手に渡っています", "red");
    return buttons(["いまの顔を見る", look, true]);
  }
  await refresh();
  gauge(data.score, state.threshold, 100, `/ 100（${state.threshold} 以上で成功）`);
  if (data.passed) {
    say("奪い取った！", "のっぺらぼうは、あなたのものです。今度はあなたの変顔をかぶせます", "ok");
    buttons(["自分の変顔を作る", lend, true]);
  } else {
    say("似ていない。失敗", "この顔の持ち主に1点入りました。もう一度挑戦できます", "red");
    buttons(["もう一度真似する", imitate, true], ["やめる", look]);
  }
}

async function lend() {
  await refresh();
  if (!(await openCamera())) return buttons(["もう一度", lend, true]);
  mode = "lend";
  drawGhost(null);
  say("あなたの変顔を、のっぺらぼうに貸してください", "次の誰かが真似しにきます。真似しにくい顔ほど、あなたの点が増えます");
  live((pose) => gauge(strength(pose), state.minStrength, state.minStrength * 4, "顔の強さ（赤い線より右なら貸せます）"));
  buttons(["この顔を貸す", wear, true]);
}

async function wear() {
  const pose = await countdown("その顔のまま");
  if (!pose || strength(pose) < state.minStrength) {
    say("顔がおとなしすぎます", "真顔に近いと真似する意味がないので、もっと大きく動かしてください", "red");
    return buttons(["この顔を貸す", wear, true]);
  }
  stopCamera();
  const { status } = await call("/api/wear", { me, pose: encodePose(pose), key: crypto.randomUUID() });
  if (status !== 200) {
    say("貸せませんでした", "もう一度どうぞ", "red");
    return buttons(["もう一度", lend, true]);
  }
  await holder();
}

async function holder() {
  stopCamera();
  mode = "holder";
  $("gauge").hidden = true;
  await refresh();
  say("のっぺらぼうは、あなたの顔をかぶっています", `真似に失敗した人：${state.fails}人。誰かが真似に成功すると、のっぺらぼうは去ります`);
  buttons(["顔を作り直す", lend]);
}

// Keep the holder's and the waiting visitor's view fresh. Nothing is polled while the camera is on.
setInterval(async () => {
  if (busy || camera) return;
  if (mode === "holder") {
    await refresh();
    if (!state.isHolder) {
      say("のっぺらぼうを奪われました", "誰かがあなたの顔を真似しきりました。今度はその人の顔を真似できます", "red");
      mode = "look";
      buttons(["その顔を見る", look, true]);
    } else say("のっぺらぼうは、あなたの顔をかぶっています", `真似に失敗した人：${state.fails}人。誰かが真似に成功すると、のっぺらぼうは去ります`);
  } else if (mode === "look") {
    const before = state?.face;
    await refresh();
    if (state.face !== before) void look();
  }
}, 2000);

// Leaving or hiding the page stops the camera at once.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && camera) void look();
});
window.addEventListener("pagehide", stopCamera);

void look();
