/**
 * The ghost's face: a pale mask drawn from a pose. It is the lender's own movements, not a character.
 * With no pose it is blank: a face with nothing on it.
 * Drawn like a mirror: what the lender did with their left side shows on the left of the screen.
 */
const NS = "http://www.w3.org/2000/svg";

export function createMask(svg: SVGSVGElement): (pose: Record<string, number> | null) => void {
  svg.setAttribute("viewBox", "0 0 200 240");
  svg.innerHTML = `
    <defs><radialGradient id="skin" cx="50%" cy="42%" r="60%">
      <stop offset="0" stop-color="#f1e9d6"/><stop offset=".8" stop-color="#d9ccac"/><stop offset="1" stop-color="#b9ab8a"/>
    </radialGradient></defs>
    <ellipse data-k="head" cx="100" cy="120" rx="70" ry="92" fill="url(#skin)"/>
    <g data-k="features">
      <path data-k="browL" fill="none" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/>
      <path data-k="browR" fill="none" stroke="#1b1b1b" stroke-width="4" stroke-linecap="round"/>
      <ellipse data-k="eyeL" fill="#0b0c10"/><ellipse data-k="eyeR" fill="#0b0c10"/>
      <circle data-k="pupilL" r="3.2" fill="#f1e9d6"/><circle data-k="pupilR" r="3.2" fill="#f1e9d6"/>
      <path data-k="nose" fill="none" stroke="#1b1b1b" stroke-opacity=".4" stroke-width="2" stroke-linecap="round"/>
      <path data-k="mouth" fill="#0b0c10" stroke="#1b1b1b" stroke-width="2.5" stroke-linejoin="round"/>
    </g>`;
  const el = (k: string) => svg.querySelector(`[data-k="${k}"]`) as SVGElement;
  const set = (k: string, attrs: Record<string, string | number>) => {
    const node = el(k);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  };
  void NS;

  return (pose) => {
    el("features").style.display = pose ? "" : "none";
    if (!pose) {
      set("head", { rx: 70, ry: 92, cy: 120 });
      svg.style.transform = "";
      el("features").removeAttribute("transform");
      return;
    }
    const v = (name: string) => pose[name] ?? 0;
    const both = (name: string) => (v(name + "Left") + v(name + "Right")) / 2;

    // Head: lean rotates the whole face, turning and nodding slide the features across it.
    const lean = (v("headLeanRight") - v("headLeanLeft")) * 22;
    const dx = (v("headTurnRight") - v("headTurnLeft")) * 20 + (v("jawRight") - v("jawLeft")) * 3;
    const dy = (v("headDown") - v("headUp")) * 16;
    svg.style.transform = `rotate(${lean}deg)`;
    el("features").setAttribute("transform", `translate(${dx} ${dy})`);
    set("head", { rx: 70 + v("cheekPuff") * 9, ry: 92 + v("jawOpen") * 10, cy: 120 + v("jawOpen") * 8 });

    for (const [side, x, out] of [["Left", 70, -1], ["Right", 130, 1]] as const) {
      const s = side === "Left" ? "L" : "R";
      const down = v("browDown" + side);
      const innerY = 86 - v("browInnerUp") * 11 + down * 9;
      const outerY = 88 - v("browOuterUp" + side) * 11 + down * 3;
      set("brow" + s, { d: `M${x + out * 18} ${outerY} Q${x} ${Math.min(innerY, outerY) - 4} ${x - out * 16} ${innerY}` });

      const open = Math.max(0.7, 8.5 * (1 - v("eyeBlink" + side)) * (1 - v("eyeSquint" + side) * 0.45) + v("eyeWide" + side) * 5);
      const eyeY = 108 - v("cheekSquint" + side) * 2;
      set("eye" + s, { cx: x, cy: eyeY, rx: 15, ry: open });
      // "Out" is away from the nose: to the left for the left eye, to the right for the right eye.
      const lookX = (v("eyeLookOut" + side) - v("eyeLookIn" + side)) * out * 8;
      const lookY = (v("eyeLookDown" + side) - v("eyeLookUp" + side)) * 4;
      set("pupil" + s, { cx: x + lookX, cy: eyeY + lookY, opacity: open < 2.2 ? 0 : 1 });
    }

    const sneer = both("noseSneer");
    set("nose", { d: `M100 ${122 - sneer * 4} L${95 - sneer * 3} ${148 - sneer * 5} L${105 + sneer * 3} ${148 - sneer * 5}` });

    // Mouth: two corners, an upper lip and a lower lip.
    const slide = (v("mouthRight") - v("mouthLeft")) * 11;
    const round = Math.max(v("mouthPucker"), v("mouthFunnel") * 0.7);
    const width = 32 + both("mouthSmile") * 13 + both("mouthStretch") * 11 + both("mouthDimple") * 4 - round * 17 - both("mouthPress") * 3;
    const cx = 100 + slide;
    const corner = (side: string) => 168 - v("mouthSmile" + side) * 10 + v("mouthFrown" + side) * 9;
    const gap = v("jawOpen") * 36 + v("mouthFunnel") * 9 + both("mouthLowerDown") * 6 + both("mouthUpperUp") * 4 + v("mouthPucker") * 4 - v("mouthClose") * 6;
    const upper = 166 - both("mouthUpperUp") * 5 - v("mouthShrugUpper") * 3 + both("mouthSmile") * 2;
    const lower = upper + 2 + Math.max(0, gap) + v("mouthShrugLower") * 2;
    const L = cx - width / 2;
    const R = cx + width / 2;
    // A quadratic curve reaches only halfway to its control point, so the control points are pushed out twice as far.
    const mid = (corner("Left") + corner("Right")) / 2;
    const top = mid + 2 * (upper - mid);
    const bottom = mid + 2 * (lower + both("mouthSmile") * 4 - mid);
    set("mouth", { d: `M${L} ${corner("Left")} Q${cx} ${top} ${R} ${corner("Right")} Q${cx} ${bottom} ${L} ${corner("Left")} Z` });
  };
}
