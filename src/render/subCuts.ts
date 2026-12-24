// A long sentence would keep one picture on screen for five or six seconds. Here a long scene is cut
// into several shots: its own picture, with short inserts made from its own words. The sound, the
// captions and the number of frames stay exactly the same.
import type { CaptionWord, Scene } from "../types.ts";
import { keyWordIndex } from "./camera.ts";

export interface Shot {
  /** First frame, counted from the start of the scene. */
  startFrame: number;
  frameCount: number;
  scene: Scene;
  /** True for the scene's own picture: coming back to it continues the animation instead of restarting it. */
  usesSceneClock: boolean;
}

const LONG_SHOT_MS = 3200;
const MIN_SHOT_SEC = 0.9;
const NUMBER = /₹\s?\d[\d,.]*|\d[\d,.]*\s?%|\b\d{2,}\b/;

/** What an insert can show: the number that is mentioned, or the first words on the card. */
function insertsFor(scene: Scene): { cardId: "big-number" | "headline"; text: string }[] {
  const inserts: ReturnType<typeof insertsFor> = [];
  const spoken = scene.audioSync ?? "";
  const number = NUMBER.exec(spoken);
  if (number) {
    const after = spoken.slice(number.index + number[0].length).trim().split(/\s+/).slice(0, 3).join(" ");
    inserts.push({ cardId: "big-number", text: `${number[0].trim()} | ${after.replace(/[.,!?…]+$/, "")}` });
  }
  const phrase = (scene.textOverlay ?? "").split(/[;|]/)[0]!.trim();
  if (phrase && !(number && phrase.includes(number[0]))) inserts.push({ cardId: "headline", text: phrase });
  return inserts;
}

/** Cut points between words, away from the word that the camera reacts to. */
function cutTimes(words: CaptionWord[], durationMs: number, shots: number): number[] {
  const key = words[keyWordIndex(words)];
  const hitsKey = (ms: number) => key !== undefined && ms > key.startMs - 150 && ms < key.endMs + 150;
  const gaps = words.slice(1).map((word, index) => (words[index]!.endMs + word.startMs) / 2);
  return Array.from({ length: shots - 1 }, (_, index) => {
    const ideal = ((index + 1) * durationMs) / shots;
    const nearby = gaps
      .filter((gap) => Math.abs(gap - ideal) <= 450 && !hitsKey(gap))
      .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal));
    return nearby[0] ?? (key && hitsKey(ideal) ? key.endMs + 160 : ideal);
  });
}

/** The shots of a scene. Their frame counts always add up to `sceneFrames`. */
export function planShots(scene: Scene, sceneFrames: number, fps: number): Shot[] {
  const whole: Shot[] = [{ startFrame: 0, frameCount: sceneFrames, scene, usesSceneClock: true }];
  const durationMs = (sceneFrames / fps) * 1000;
  const inserts = insertsFor(scene);
  // A card already shows its own words. Only pictures and footage need inserts.
  const primary = scene.sources[0];
  if (durationMs <= LONG_SHOT_MS * 1.5 || inserts.length === 0 || primary?.cardId) return whole;

  // Start and end on the scene's own picture, with the inserts in between.
  const count = inserts.length === 1 ? 3 : 5;
  const words = scene.captionWords ?? [];
  const minFrames = Math.ceil(fps * MIN_SHOT_SEC);
  if (sceneFrames < count * minFrames) return whole;
  const starts = [0];
  for (const [index, ms] of cutTimes(words, durationMs, count).entries()) {
    const earliest = starts.at(-1)! + minFrames;
    const latest = sceneFrames - minFrames * (count - 1 - index);
    starts.push(Math.min(latest, Math.max(earliest, Math.round((ms / 1000) * fps))));
  }

  return starts.map((startFrame, index) => {
    const frameCount = (starts[index + 1] ?? sceneFrames) - startFrame;
    const insert = index % 2 === 1 ? inserts[(index - 1) / 2] : undefined;
    if (!insert) return { startFrame, frameCount, scene, usesSceneClock: true };
    const startMs = (startFrame / fps) * 1000;
    return {
      startFrame,
      frameCount,
      usesSceneClock: false,
      scene: {
        ...scene,
        composition: "SOLO",
        splitConfig: undefined,
        durationMs: Math.round((frameCount / fps) * 1000),
        textOverlay: insert.text,
        sources: [{ slot: "primary", type: "CARD", cardId: insert.cardId }],
        // Every word stays in the list, on the clock of the insert, so the caption runs on.
        captionWords: words.map((word) => ({ ...word, startMs: word.startMs - startMs, endMs: word.endMs - startMs })),
      },
    };
  });
}
