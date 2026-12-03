import { matchScore, strength, type Part } from "../face/match.ts";
import { channels, decodePose, encodePose, medianPose, toPose, type RawFace } from "../face/pose.ts";
import { RESTING, SLIDER_KEYS, sliderPose, sliderView, type Sliders } from "../face/sliders.ts";
import { averageFace, startCamera, type Camera } from "./camera.ts";
import { createMask } from "./mask.ts";

type Src = "cam" | "slider";
interface Notice { kind: "turned" | "stolen"; who: string | null; score: number; turnedAway: number }
interface State {
  token: string; demo: boolean; rev: number; isHolder: boolean; ownerName: string | null; reign: number; holders: number;
  phase: "open" | "arranging"; face: { t: string; src: Src } | null; provisional: boolean; arrangeInMs: number | null;
  turnedAway: number; triesLeft: number; threshold: number; sliderThreshold: number; minStrength: number;
  notices: Notice[]; reigns: { reign: number; who: string | null; turnedAway: number; to: number | null; stealScore: number | null }[];
}
interface AttemptReply {
  ok: boolean; reason?: "holder" | "no-face" | "no-tries" | "cannot" | "taken" | "busy";
  result?: { score: number; passed: boolean; limit: number; triesLeft: number; worst: Part | null; best: Part | null };
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const el = (tag: string, text: string, cls = "") => Object.assign(document.createElement(tag), { textContent: text, className: cls });

// Who am I: a random id kept in this browser. `?me=b` lets one Mac play two people in two windows.
const params = new URLSearchParams(location.search);
const me = params.get("me") ?? (localStorage.noppera ??= crypto.randomUUID());
const PART_NAMES: Record<Part, string> = { brow: "眉", eye: "目", gaze: "視線", mouth: "口", cheek: "頬", head: "首の向き" };
const SLIDER_LABELS: Record<keyof Sliders, string> = { brow: "眉", eye: "目", gaze: "視線", smile: "口角", lips: "結ぶ／すぼめる", jaw: "口の開き", turn: "首の向き" };

const drawGhost = createMask($("ghost") as unknown as SVGSVGElement);
const drawMe = createMask($("me") as unknown as SVGSVGElement);
drawMe(null);

let token = "noppera";
let state: State;
let target: Uint8Array | null = null;
let camera: Camera | null = null;
let rest: RawFace | null = null;
let recent: Uint8Array[] = [];
let mode: "look" | "play" | "holder" = "look";
/** Once the camera has failed or been turned down, faces are made by hand. */
let byHand = params.has("nocam");
let hand: Sliders = { ...RESTING };
let busy = false;
let run = 0;

const say = (message: string, sub = "", tone: "" | "red" | "ok" = "") => {
  $("msg").textContent = message;
  $("msg").className = "msg " + tone;
  $("sub").textContent = sub;
};

function buttons(...list: ([label: string, action: () => void, main?: boolean] | null)[]) {
  const box = $("controls");
  box.innerHTML = "";
  for (const item of list) {
    if (!item) continue;
    const b = el("button", item[0], item[2] ? "main" : "") as HTMLButtonElement;
    b.disabled = busy;
    b.onclick = item[1];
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
  state = (await call<State>(`/api/state?me=${encodeURIComponent(me)}&token=${encodeURIComponent(token)}`)).data;
  target = decodePose(state.face?.t);
  const who = state.isHolder ? "あなた" : (state.ownerName ?? "誰か");
  $("world").replaceChildren(`世界に1体 ・ ${state.reign}代目の持ち主は `, el("b", who), ` ・ 追い返した人 `, el("b", `${state.turnedAway}人`));
  drawGhost(target ? channels(target) : null);
  const made = state.face?.src === "slider" ? "・手で作った顔" : "";
  $("ghostCap").textContent = !target ? "のっぺらぼう（まだ顔がない）" : state.isHolder ? `のっぺらぼう（あなたの顔${made}）` : state.provisional ? "のっぺらぼう（奪ったときの顔）" : `のっぺらぼう（${who}の顔${made}）`;
  $("banner").hidden = !state.demo;

  $("notices").replaceChildren(...state.notices.map((n) =>
    n.kind === "turned"
      ? el("li", `${n.who ?? "誰か"}：一致度${n.score}、追い返した（これで${n.turnedAway}人）`)
      : el("li", `${n.who ?? "誰か"}に顔を奪われました（一致度${n.score}）。追い返した人 ${n.turnedAway}`, "hot")));
  $("noNotices").hidden = state.notices.length > 0;
  $("reigns").replaceChildren(...state.reigns.map((r) => {
    const row = document.createElement("tr");
    row.append(el("td", `${r.reign}`, "num"), el("td", r.who ?? "誰か"), el("td", `${r.turnedAway}人`, "num"), el("td", r.to === null ? "いまの持ち主" : `${r.stealScore}`, "num"));
    return row;
  }));
}

function stopInput() {
  run++;
  camera?.stop();
  camera = null;
  recent = [];
  $("meBox").hidden = true;
  $("sliders").hidden = true;
}

/** Turn the camera on and take the resting face. On any failure, say why in a few words and switch to making faces by hand. */
async function openCamera(): Promise<boolean> {
  busy = true;
  buttons();
  say("カメラを準備しています", "映像は表示も保存もしません。顔の動きの数字だけを使います");
  const giveUp = (why: string) => {
    stopInput();
    busy = false;
    byHand = true;
    say(why, "手で顔を作れます。スライダーに切り替えます");
    return false;
  };
  try {
    camera = await startCamera($<HTMLVideoElement>("cam"));
  } catch (error) {
    return giveUp((error as Error)?.name === "NotAllowedError" ? "カメラが許可されませんでした" : "カメラが使えませんでした");
  }
  for (let i = 0; i < 60 && !camera.read(); i++) await wait(66);
  // For checking the flow with a still picture as the camera: `?rest=zero` measures from an empty face instead of the person's own.
  if (params.get("rest") === "zero") rest = { shapes: {}, yaw: 0, pitch: 0, roll: 0 };
  if (!rest) {
    say("力を抜いて、正面を見てください", "あなたのふだんの顔を1秒だけ測ります。ここからの動きを比べます");
    await wait(700);
    const frames: RawFace[] = [];
    for (let i = 0; i < 15; i++) {
      const face = camera?.read();
      if (face) frames.push(face);
      await wait(66);
    }
    if (frames.length < 6) return giveUp("顔が見つかりませんでした");
    rest = averageFace(frames);
  } else if (!camera.read()) return giveUp("顔が見つかりませんでした");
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

/** Seven sliders in place of the camera. */
function sliders(onPose: (pose: Uint8Array) => void) {
  run++;
  const box = $("sliders");
  box.hidden = false;
  $("meBox").hidden = false;
  const update = () => {
    const pose = sliderPose(hand);
    drawMe(channels(pose));
    onPose(pose);
    debug(pose);
  };
  box.replaceChildren(...SLIDER_KEYS.map((key) => {
    const input = Object.assign(document.createElement("input"), { type: "range", min: key === "jaw" ? "0" : "-1", max: "1", step: "0.05", value: String(hand[key]) });
    input.oninput = () => {
      hand = { ...hand, [key]: Number(input.value) };
      update();
    };
    const label = document.createElement("label");
    label.append(el("span", SLIDER_LABELS[key]), input);
    return label;
  }));
  update();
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
  $("debug").textContent = `me ${me}  token ${token}  tracker ${camera?.delegate ?? "-"}\nお題  ${target ? top(target) : "-"}\nあなた ${top(pose)}\n強さ ${strength(pose).toFixed(2)}`;
}

/* ---------- the screens ---------- */

async function look(): Promise<void> {
  stopInput();
  mode = "look";
  $("gauge").hidden = true;
  await refresh();
  if (state.isHolder && state.phase === "open") return holder();
  if (state.isHolder) {
    // The camera opens only on a tap, never by itself.
    say("のっぺらぼうは、あなたのものです", "あなたの変顔をかぶせて送り出してください。10分たつと、奪ったときの顔がお題になります", "ok");
    return buttons(["自分の顔を決める", lend, true]);
  }
  if (!target) {
    const minutes = Math.max(1, Math.ceil((state.arrangeInMs ?? 0) / 60_000));
    say("いま新しい持ち主が顔を決めています", `あと${minutes}分たっても決まらなければ、その人が奪ったときの顔がお題になります`);
    return buttons(["もう一度見る", look]);
  }
  if (state.triesLeft <= 0) {
    say("この持ち主にはもう挑めません", "3回とも届きませんでした。次の持ち主を待ちましょう", "red");
    return buttons(["もう一度見る", look]);
  }
  say("この顔を真似て、のっぺらぼうを奪え", `一致度 ${state.threshold} 以上で奪えます（手で作るときは ${state.sliderThreshold}）。挑めるのはあと${state.triesLeft}回`);
  buttons(byHand ? ["真似する（手で作る）", imitate, true] : ["真似する（カメラ）", imitate, true], byHand ? ["カメラで真似る", () => { byHand = false; void imitate(); }] : ["カメラを使わない", () => { byHand = true; void imitate(); }], ["もう一度見る", look]);
}

async function imitate(): Promise<void> {
  if (!target) return look();
  stopInput();
  mode = "play";
  const goal = target;
  if (!byHand && !(await openCamera())) await wait(1400);
  if (byHand) {
    const view = sliderView(goal);
    say("スライダーで同じ顔を作ってください", `左がお題、右があなた。一致度 ${state.sliderThreshold} 以上で奪えます（あと${state.triesLeft}回）`);
    sliders((pose) => gauge(matchScore(view, pose), state.sliderThreshold, 100, `/ 100（${state.sliderThreshold} 以上で成功）`));
    return buttons(["これで勝負", () => judge(sliderPose(hand), "slider"), true], ["カメラで真似る", () => { byHand = false; void imitate(); }], ["やめる", look]);
  }
  say("同じ顔を作ってください", `左がお題、右があなた。そろったら「これで勝負」（あと${state.triesLeft}回）`);
  live((pose) => gauge(matchScore(goal, pose), state.threshold, 100, `/ 100（${state.threshold} 以上で成功）`));
  buttons(["これで勝負", async () => judge(await countdown("そのまま"), "cam"), true], ["カメラを使わない", () => { byHand = true; void imitate(); }], ["真顔を測り直す", () => { rest = null; void imitate(); }], ["やめる", look]);
}

async function judge(pose: Uint8Array | null, src: Src): Promise<void> {
  stopInput();
  if (!pose) {
    say("顔が見つかりませんでした", "この回は数えません。もう一度どうぞ", "red");
    return buttons(["もう一度", imitate, true], ["カメラを使わない", () => { byHand = true; void imitate(); }]);
  }
  const { data } = await call<AttemptReply>("/api/attempt", { me, token, src, pose: encodePose(pose), key: crypto.randomUUID(), mimic: !$<HTMLInputElement>("notMimic").checked });
  await refresh();
  const result = data.result;
  if (!data.ok || !result) {
    const why: Record<string, [string, string]> = {
      "no-face": ["一瞬差で別の人が奪いました", "のっぺらぼうは、もう別の誰かの手に渡っています"],
      taken: ["一瞬差で別の人が奪いました", "のっぺらぼうは、もう別の誰かの手に渡っています"],
      "no-tries": ["この持ち主にはもう挑めません", "次の持ち主を待ちましょう"],
      cannot: ["この顔は手では真似できません", "スライダーで動かせない所だけでできた顔です。カメラで挑んでください"],
      holder: ["いまの持ち主はあなたです", ""],
      busy: ["混み合っています", "もう一度どうぞ"],
    };
    say(...(why[data.reason ?? "busy"] ?? why.busy!), "red");
    return buttons(["いまの顔を見る", look, true]);
  }
  gauge(result.score, result.limit, 100, `/ 100（${result.limit} 以上で成功）`);
  if (result.passed) {
    $("flash").classList.remove("on");
    void $("flash").offsetWidth;
    $("flash").classList.add("on");
    try { navigator.vibrate?.([60, 40, 160]); } catch { /* not every device vibrates */ }
    say("奪い取った！", "のっぺらぼうは、あなたのものです。10分以内に、あなたの変顔をかぶせて送り出します", "ok");
    return buttons(["自分の顔を決める", lend, true]);
  }
  const hint = result.worst ? `${result.best ? PART_NAMES[result.best] + "はいい、" : ""}${PART_NAMES[result.worst]}がずれてる。` : "";
  if (result.triesLeft <= 0) {
    say("追い返されました", `${hint}3回とも届きませんでした。この顔の持ち主に1点入ります。次の持ち主を待ちましょう`, "red");
    return buttons(["もう一度見る", look, true]);
  }
  say("届かなかった", `${hint}あと${result.triesLeft}回挑めます`, "red");
  buttons(["もう一度真似する", imitate, true], ["やめる", look]);
}

async function lend(): Promise<void> {
  stopInput();
  mode = "play";
  await refresh();
  if (!state.isHolder) return look();
  if (!byHand && !(await openCamera())) await wait(1400);
  drawGhost(null);
  const note = "顔の強さ（赤い線より右なら送り出せます）";
  if (byHand) {
    say("スライダーで、あなたの変顔を作ってください", "次の誰かが真似しにきます。お題には「手で作った顔」と出ます");
    sliders((pose) => gauge(strength(pose), state.minStrength, state.minStrength * 4, note));
    return buttons(["これで送り出す", () => wear(sliderPose(hand), "slider"), true], ["カメラで作る", () => { byHand = false; void lend(); }]);
  }
  say("あなたの変顔を、のっぺらぼうにかぶせてください", "次の誰かが真似しにきます。3回とも追い返すたびに、あなたに1点");
  live((pose) => gauge(strength(pose), state.minStrength, state.minStrength * 4, note));
  buttons(["これで送り出す", async () => wear(await countdown("その顔のまま"), "cam"), true], ["カメラを使わない", () => { byHand = true; void lend(); }]);
}

async function wear(pose: Uint8Array | null, src: Src): Promise<void> {
  if (!pose || strength(pose) < state.minStrength) {
    say("それは真顔です", "真似する所がありません。もっと大きく動かしてください", "red");
    return buttons(["やり直す", lend, true]);
  }
  stopInput();
  const { status } = await call("/api/wear", { me, token, src, pose: encodePose(pose), key: crypto.randomUUID() });
  if (status !== 200) {
    say(status === 422 ? "それは真顔です" : "送り出せませんでした", "もう一度どうぞ", "red");
    return buttons(["やり直す", lend, true]);
  }
  await holder();
}

const holderText = () => say("のっぺらぼうは、あなたの顔をかぶっています", `追い返した人：${state.turnedAway}人。誰かが真似しきると、のっぺらぼうは去ります`);

async function holder(): Promise<void> {
  stopInput();
  mode = "holder";
  $("gauge").hidden = true;
  await refresh();
  holderText();
  buttons(state.demo ? null : ["早送りで見る（デモ）", startDemo, true], ["顔を決め直す", lend]);
}

/** A separate demo ghost that wears my face, on a fast clock: sample visitors come, fail, and at last one takes it. */
async function startDemo(): Promise<void> {
  const { status, data } = await call<{ token?: string }>("/api/demo/start", { me });
  if (status !== 200 || !data.token) return;
  token = data.token;
  await holder();
}

$("backReal").onclick = () => {
  token = "noppera";
  void look();
};

// Keep the holder's and the waiting visitor's view fresh. Nothing is polled while a face is being made.
setInterval(async () => {
  if (busy || mode === "play") return;
  if (mode === "holder") {
    await refresh();
    if (state.isHolder) return holderText();
    mode = "look";
    const stolen = state.notices.find((n) => n.kind === "stolen");
    say("のっぺらぼうを奪われました", stolen ? `${stolen.who ?? "誰か"}があなたの顔を真似しきりました（一致度${stolen.score}）。追い返した人 ${stolen.turnedAway}。歴代の持ち主の表に残ります` : "誰かがあなたの顔を真似しきりました", "red");
    buttons(["もう一度奪いに行く", look, true]);
  } else if (mode === "look" && $("controls").textContent?.includes("もう一度見る")) {
    const before = JSON.stringify([state?.face, state?.triesLeft, state?.isHolder]);
    await refresh();
    if (JSON.stringify([state.face, state.triesLeft, state.isHolder]) !== before) void look();
  }
}, 1500);

// Leaving or hiding the page stops the camera at once.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && camera) void look();
});
window.addEventListener("pagehide", stopInput);

void look();
