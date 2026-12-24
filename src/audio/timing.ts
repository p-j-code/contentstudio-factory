// Fits the picture to the sound. The deriver only guesses how long a scene takes; the recorded voice
// knows. All functions here only ever add time, so a sentence is never cut off.
import { DEFAULT_SCENE_MS, type CaptionWord, type Scene, type VoiceTrack } from "../types.ts";

const VOICE_TAIL_MS = 250;
const MIN_SCENE_MS = 3200;
/** Shorter reels feel thin. The last scene, with the call to action, is held a little longer. */
const MIN_TOTAL_MS = 24_000;
const MAX_HOLD_MS = 3500;
/** The most that a scene may grow to reach the next beat. */
const MAX_STRETCH_MS = 700;

/**
 * When each word is spoken. The speech service does not tell, so longer words get more time. This is
 * close enough for lines of a dozen words.
 */
export function wordTimings(line: string, durationMs: number): CaptionWord[] {
  const words = line.split(/\s+/).filter(Boolean);
  const letters = words.reduce((sum, word) => sum + word.length, 0);
  let at = 0;
  return words.map((word) => {
    const startMs = Math.round(at);
    at += (word.length / letters) * durationMs;
    return { word, startMs, endMs: Math.round(at) };
  });
}

/** Scenes with the length of their recorded voice, and captions to match. */
export function fitScenesToVoice(scenes: Scene[], voice: VoiceTrack, options: { minTotalMs?: number } = {}): Scene[] {
  const fitted = scenes.map((scene, index) => {
    const clip = voice.clips.find((entry) => entry.index === index);
    if (!clip) return { ...scene, durationMs: scene.durationMs ?? DEFAULT_SCENE_MS, captionWords: undefined };
    return {
      ...scene,
      durationMs: Math.max(MIN_SCENE_MS, clip.durationMs + VOICE_TAIL_MS),
      captionWords: wordTimings(scene.audioSync ?? "", clip.durationMs),
    };
  });
  const missing = (options.minTotalMs ?? MIN_TOTAL_MS) - fitted.reduce((sum, scene) => sum + scene.durationMs, 0);
  const last = fitted.at(-1);
  if (last && missing > 0) last.durationMs += Math.min(missing, MAX_HOLD_MS);
  return fitted;
}

export const beatMs = (bpm: number) => 60_000 / bpm;

/** How far into the music to start, so that a bar begins at `momentMs`. */
export function musicTrim(momentMs: number, bpm: number): number {
  const bar = beatMs(bpm) * 4;
  return ((-momentMs % bar) + bar) % bar;
}

/** Move every cut to the next half bar, if that is near enough. */
export function snapCutsToBeat(scenes: Scene[], bpm: number, trimMs: number): Scene[] {
  const grid = beatMs(bpm) * 2;
  let startMs = 0;
  return scenes.map((scene) => {
    const durationMs = scene.durationMs ?? DEFAULT_SCENE_MS;
    const endMs = startMs + durationMs;
    const add = Math.ceil((endMs + trimMs) / grid - 1e-6) * grid - (endMs + trimMs);
    const stretched = add <= MAX_STRETCH_MS ? durationMs + add : durationMs;
    startMs += stretched;
    return { ...scene, durationMs: stretched };
  });
}
