// Mixes voice, sound effects and music into one track with a single ffmpeg call.
import type { AudioMix } from "../types.ts";
import { runProgram } from "../process.ts";

export interface AudioGraph {
  inputs: string[];
  filter: string;
  output: string;
}

const seconds = (ms: number) => (ms / 1000).toFixed(3);

/** The ffmpeg filter for a mix, or null when there is nothing to hear. */
export function buildAudioGraph(mix: AudioMix): AudioGraph | null {
  const inputs: string[] = [];
  const filters: string[] = [];
  const add = (file: string) => inputs.push(file) - 1;
  const FORMAT = "aresample=48000,aformat=channel_layouts=stereo";

  const front: string[] = [];
  mix.voice.forEach((clip, index) => {
    // Every line gets the same loudness first, because speech services vary from sentence to sentence.
    filters.push(
      `[${add(clip.file)}:a]loudnorm=I=-16:TP=-1.5:LRA=11,${FORMAT},adelay=${Math.round(clip.offsetMs)}:all=1[voice${index}]`,
    );
    front.push(`[voice${index}]`);
  });
  mix.effects.forEach((effect, index) => {
    filters.push(
      `[${add(effect.file)}:a]${FORMAT},volume=${effect.volume},adelay=${Math.max(0, Math.round(effect.offsetMs))}:all=1[effect${index}]`,
    );
    front.push(`[effect${index}]`);
  });
  if (front.length > 0) {
    // normalize=0: otherwise every extra effect would make the voice quieter.
    filters.push(`${front.join("")}amix=inputs=${front.length}:duration=longest:normalize=0,apad=whole_dur=${seconds(mix.totalMs)}[front]`);
  }

  if (mix.music) {
    const { file, volume, fadeInMs, fadeOutMs, trimMs } = mix.music;
    const start = trimMs / 1000;
    filters.push(
      `[${add(file)}:a]${FORMAT},aloop=loop=-1:size=2e9,atrim=start=${start.toFixed(3)}:duration=${seconds(mix.totalMs)},asetpts=PTS-STARTPTS,` +
        `volume=${volume},afade=t=in:d=${seconds(fadeInMs)},afade=t=out:st=${seconds(Math.max(0, mix.totalMs - fadeOutMs))}:d=${seconds(fadeOutMs)}[music]`,
    );
  }

  if (front.length > 0 && mix.music) {
    // The music steps back while someone speaks. The voice is needed twice, as the control signal
    // and as itself, and a label can only be used once.
    filters.push(
      "[front]asplit=2[control][foreground]",
      "[music][control]sidechaincompress=threshold=0.05:ratio=12:attack=80:release=300[quiet]",
      "[quiet][foreground]amix=inputs=2:duration=longest:normalize=0[mixed]",
    );
  } else if (front.length > 0) {
    filters.push("[front]anull[mixed]");
  } else if (mix.music) {
    filters.push("[music]anull[mixed]");
  } else {
    return null;
  }
  // -14 LUFS is what the social platforms play at.
  filters.push(`[mixed]loudnorm=I=-14:TP=-1.5:LRA=11,${FORMAT}[out]`);
  return { inputs, filter: filters.join(";"), output: "[out]" };
}

/** Write the mix to a WAV file. Returns false when there is nothing to hear. */
export async function renderAudio(mix: AudioMix, outFile: string): Promise<boolean> {
  const graph = buildAudioGraph(mix);
  if (!graph) return false;
  await runProgram("ffmpeg", [
    "-y",
    ...graph.inputs.flatMap((file) => ["-i", file]),
    ...["-filter_complex", graph.filter, "-map", graph.output],
    ...["-t", seconds(mix.totalMs), "-c:a", "pcm_s16le", outFile],
  ]);
  return true;
}
