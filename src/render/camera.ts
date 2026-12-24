// A virtual camera. Every scene drifts or zooms a little, and gives a small push on the word that
// matters most, using the same word timings as the captions.
import type { CaptionWord, Scene } from "../types.ts";
import { clamp01, easeInOut, easeOut, lerp, pulse, spring, wobble } from "./easing.ts";

export interface CameraPunch {
  /** When, as a fraction of the scene. */
  at: number;
  /** Extra zoom at the peak. */
  scale: number;
  width: number;
}
export interface CameraMove {
  zoomFrom: number;
  zoomTo: number;
  /** Final offset in percent of the frame. */
  panX: number;
  panY: number;
  ease: "out" | "inout" | "spring";
  wobble: number;
  seed: number;
  punches: CameraPunch[];
}

/** Runs in the page, see easing.ts. */
export function cameraAt(move: CameraMove, p: number): { scale: number; x: number; y: number } {
  const t = clamp01(p);
  const e = move.ease === "spring" ? spring(t) : move.ease === "inout" ? easeInOut(t) : easeOut(t);
  let scale = lerp(move.zoomFrom, move.zoomTo, e);
  for (const punch of move.punches) scale += punch.scale * pulse(t, punch.at, punch.width);
  scale = Math.max(1, scale);
  // Zooming in leaves a margin outside the frame. Panning further than that would show the edge.
  const margin = (scale - 1) * 50;
  const keepInside = (value: number) => Math.min(margin, Math.max(-margin, value));
  return {
    scale,
    x: keepInside(move.panX * e + move.wobble * wobble(t * 3.1, move.seed)),
    y: keepInside(move.panY * e + move.wobble * wobble(t * 2.7, move.seed + 7.3)),
  };
}

const EMPHASIS = new Set([
  ..."secret mistake warning stop never truth real why how danger loss profit free proof trap myth".split(" "),
  // The same idea in Hinglish.
  ..."galti sach jhooth mat kabhi nuksan saavdhan kyun kaise".split(" "),
]);
const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}₹%]+/gu, "");

/**
 * The word that deserves the push: a number, else a strong word, else the longest one. A sentence of
 * short words gets none, because a push on a filler word looks like a fault.
 */
export function keyWordIndex(words: CaptionWord[] | undefined): number {
  if (!words) return -1;
  const tokens = words.map((word) => plain(word.word));
  const number = tokens.findIndex((token) => /[\d₹%]/.test(token));
  if (number >= 0) return number;
  const strong = tokens.findIndex((token) => EMPHASIS.has(token));
  if (strong >= 0) return strong;
  let longest = -1;
  let length = 5;
  tokens.forEach((token, index) => {
    if (token.length > length) [longest, length] = [index, token.length];
  });
  return longest;
}

function punchFor(words: CaptionWord[] | undefined, durationMs: number, scale: number): CameraPunch[] {
  const word = words?.[keyWordIndex(words)];
  if (!word || !(durationMs > 0)) return [];
  const center = (word.startMs + word.endMs) / 2 / durationMs;
  const spoken = (word.endMs - word.startMs) / durationMs;
  return [
    {
      // Keep clear of the entrance and the exit of the scene.
      at: Math.min(0.94, Math.max(0.08, center)),
      scale,
      width: Math.min(0.12, Math.max(0.04, spoken * 0.8)),
    },
  ];
}

/** Pick a move from what the scene shows. Neighbouring scenes never pan the same way. */
export function cameraFor(scene: Scene, index: number): CameraMove {
  const direction = index % 2 === 0 ? 1 : -1;
  const primary = scene.sources.find((source) => source.slot === "primary") ?? scene.sources[0];
  const durationMs = scene.durationMs ?? 0;
  if (primary?.videoPath) {
    // Footage already moves, so the camera only drifts.
    return { zoomFrom: 1, zoomTo: 1.05, panX: direction, panY: -0.6 * direction, ease: "inout", wobble: 0, seed: index, punches: [] };
  }
  if (primary?.imagePath) {
    const zoomIn = index % 2 === 0;
    return {
      zoomFrom: zoomIn ? 1.06 : 1.16,
      zoomTo: zoomIn ? 1.17 : 1.06,
      panX: 2.2 * direction,
      panY: -1.2 * direction,
      ease: index === 0 ? "spring" : "inout",
      wobble: 0,
      seed: index,
      punches: punchFor(scene.captionWords, durationMs, 0.06),
    };
  }
  // Cards carry text, so they move just enough to feel alive.
  const handheld = index % 3 === 2;
  return {
    zoomFrom: handheld ? 1.01 : 1,
    zoomTo: 1.04,
    panX: 0.8 * direction,
    panY: 0.4 * direction,
    ease: "out",
    wobble: handheld ? 0.16 : 0,
    seed: index,
    punches: punchFor(scene.captionWords, durationMs, 0.05),
  };
}
