import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/**
 * P81: the privacy guard keeps refusing everything that could keep or send a picture or a sound, and lets the tag team's camera in ONE file
 * (requirements 22.21). The script is copied into a scratch folder next to small fixture files, so that these tests do not read the repository's own.
 */
const script = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "guard-privacy.sh");
const CAMERA = "apps/bone-classic/src/client/camera.ts";
const scratch: string[] = [];
afterAll(() => scratch.forEach((d) => rmSync(d, { recursive: true, force: true })));

function guard(files: Record<string, string>): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), "guard-"));
  scratch.push(root);
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "apps"), { recursive: true });
  mkdirSync(join(root, "archive"), { recursive: true });
  copyFileSync(script, join(root, "scripts", "guard-privacy.sh"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const run = spawnSync("bash", [join(root, "scripts", "guard-privacy.sh")], { encoding: "utf8" });
  return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` };
}

describe("P81: the privacy guard (requirements 22.21)", () => {
  it("lets the camera in camera.ts, with the joints only, and the microphone's loudness analyser anywhere", () => {
    const ok = guard({
      [CAMERA]: "const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });\nconst found = landmarker.detectForVideo(video, now);\n",
      "apps/bone-classic/src/client/voice.ts": "const s = await navigator.mediaDevices.getUserMedia({ audio: true });\nanalyser.getByteTimeDomainData(a);\n",
    });
    expect(ok.out).toContain("privacy guard: ok");
    expect(ok.ok).toBe(true);
  });

  it("refuses a camera anywhere else in Bone Classic, but not in the archived ghost, which has rules of its own", () => {
    const other = guard({ "apps/bone-classic/src/client/main.ts": "navigator.mediaDevices.getUserMedia({ video: true });\n" });
    expect(other.ok).toBe(false);
    expect(other.out).toContain("a camera may be opened only in apps/bone-classic/src/client/camera.ts");
    expect(guard({ "apps/edge/src/x.ts": "getUserMedia({ video: true })\n" }).ok).toBe(false);
    expect(guard({ "archive/noppera/src/camera.ts": "getUserMedia({ video: true })\n" }).ok).toBe(true);
  });

  it("refuses canvas reads, drawing a video, recording and every way of keeping a picture, in the camera's own file too", () => {
    const refused = [
      "ctx.drawImage(video, 0, 0);",
      "const c = canvas.getContext('2d');",
      "ctx.getImageData(0, 0, 1, 1);",
      "canvas.toDataURL();",
      "canvas.toBlob(() => {});",
      "await createImageBitmap(video);",
      "new MediaRecorder(stream);",
      "video.captureStream();",
      "new ImageCapture(track);",
    ];
    for (const line of refused) {
      const r = guard({ [CAMERA]: `getUserMedia({ video: true });\n${line}\n` });
      expect(r.ok, line).toBe(false);
    }
  });

  it("refuses any upload whose body is a picture, a video, pixels, landmarks or joints", () => {
    for (const body of ["frame", "frames", "video", "image", "pixels", "landmarks", "joints"]) {
      const r = guard({ "apps/bone-classic/src/client/api.ts": `fetch('/x', { method: 'POST', body: ${body} });\n` });
      expect(r.ok, body).toBe(false);
    }
    // a pose score is a number in a JSON body: that is how the shout is sent, and it is allowed
    expect(guard({ "apps/bone-classic/src/client/api.ts": "fetch('/x', { method: 'POST', body: JSON.stringify(shout) });\n" }).ok).toBe(true);
  });

  it("still refuses what it refused before: recording sound, and a location", () => {
    for (const line of ["new MediaRecorder(s)", "ctx.createScriptProcessor(1)", "navigator.geolocation.getCurrentPosition(f)", "new Blob([x])"]) {
      expect(guard({ "apps/bone-classic/src/client/x.ts": `${line};\n` }).ok, line).toBe(false);
    }
  });
});
