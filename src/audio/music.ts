// The sounds in assets/audio. All of them are made by scripts/generate-audio.ts.
import path from "node:path";
import { PROJECT_ROOT } from "../config.ts";
import { isTransition, type Transition } from "../render/transitions.ts";
import { DEFAULT_SCENE_MS, type Scene, type SoundEffect } from "../types.ts";

const AUDIO_DIR = path.join(PROJECT_ROOT, "assets/audio");
const audioFile = (name: string) => path.join(AUDIO_DIR, `${name}.mp3`);

export interface Bed {
  id: string;
  bpm: number;
  file: string;
}
/** Beds start on the first beat of a bar and loop after a whole number of bars. */
export const BEDS: Record<string, Bed> = {
  warm: { id: "warm", bpm: 84, file: audioFile("bed-warm") },
  bright: { id: "bright", bpm: 108, file: audioFile("bed-bright") },
};

/** The bed a brand asks for. No name means no music; a wrong name is an error, not silence. */
export function bedFor(name: string | undefined): Bed | undefined {
  if (!name) return undefined;
  const bed = Object.hasOwn(BEDS, name) ? BEDS[name] : undefined;
  if (!bed) throw new Error(`unknown music "${name}", use one of: ${Object.keys(BEDS).join(", ")}`);
  return bed;
}

type Sound = "impact" | "click" | "pop" | "chime" | "whoosh" | "swipe";
const SOUND_OF: Record<Transition, Sound> = {
  cut: "click",
  fade: "chime",
  slide: "swipe",
  whip: "whoosh",
  punch: "impact",
  zoom: "whoosh",
  pop: "pop",
  reveal: "chime",
};

/** Quiet: effects mark the cuts, they do not compete with the voice. */
const VOLUME = 0.2;
/** Start slightly early, so that the loud part of the sound lies on the cut. */
const EARLY_MS = 80;

/** One sound per cut, and one where the hook lands. */
export function soundEffects(scenes: Scene[], hookLandsAtMs: number | null): SoundEffect[] {
  const effects: SoundEffect[] = [];
  if (hookLandsAtMs !== null) effects.push({ file: audioFile("impact"), volume: VOLUME * 1.5, offsetMs: hookLandsAtMs });
  let cutMs = 0;
  scenes.forEach((scene, index) => {
    if (index > 0) {
      const transition = isTransition(scene.transition) ? scene.transition : "cut";
      effects.push({ file: audioFile(SOUND_OF[transition]), volume: VOLUME, offsetMs: Math.max(0, cutMs - EARLY_MS) });
    }
    cutMs += scene.durationMs ?? DEFAULT_SCENE_MS;
  });
  return effects;
}
