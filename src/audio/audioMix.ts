// Plans the whole soundtrack: voice, music and effects on one timeline.
import { HOOK_LANDS_AT } from "../render/cards/hooks.ts";
import { DEFAULT_SCENE_MS, type AudioMix, type Brand, type Scene, type VoiceTrack } from "../types.ts";
import { bedFor, soundEffects } from "./music.ts";
import { fitScenesToVoice, musicTrim, snapCutsToBeat } from "./timing.ts";

const MUSIC_VOLUME = 0.26;

/** Returns the scenes with their final lengths, together with the sound that fits them exactly. */
export function planAudio(
  scenes: Scene[],
  voice: VoiceTrack,
  brand: Brand,
  options: { minTotalMs?: number } = {},
): { scenes: Scene[]; mix: AudioMix } {
  const hook = scenes[0]?.sources[0]?.cardId;
  const hookLandsAtMs = hook === "hook-stamp" || hook === "hook-word" ? HOOK_LANDS_AT * 1000 : null;
  const bed = bedFor(brand.music);
  const trimMs = bed ? musicTrim(hookLandsAtMs ?? 0, bed.bpm) : 0;

  let timed = fitScenesToVoice(scenes, voice, options);
  if (bed) timed = snapCutsToBeat(timed, bed.bpm, trimMs);

  const starts: number[] = [];
  let totalMs = 0;
  for (const scene of timed) {
    starts.push(totalMs);
    totalMs += scene.durationMs ?? DEFAULT_SCENE_MS;
  }
  return {
    scenes: timed,
    mix: {
      totalMs,
      voice: voice.clips.map((clip) => ({ file: clip.file, offsetMs: starts[clip.index]!, durationMs: clip.durationMs })),
      effects: soundEffects(timed, hookLandsAtMs),
      ...(bed && {
        music: { id: bed.id, file: bed.file, volume: MUSIC_VOLUME, fadeInMs: 800, fadeOutMs: 1800, trimMs },
      }),
    },
  };
}
