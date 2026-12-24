// Checks on the finished picture, not on the plan. A scene can be valid in every step and still come
// out black or silent, and nothing before this point would notice.
import sharp from "sharp";
import { runProgram, type RunProgram } from "../process.ts";

const DARK = 26;
/** Above this share of nearly black pixels, a scene counts as empty. */
export const MAX_DARK_SHARE = 0.72;

export function darkShare(pixels: Uint8Array, channels: number): number {
  const count = Math.floor(pixels.length / channels);
  if (count === 0) return 0;
  let dark = 0;
  for (let i = 0; i < count * channels; i += channels) {
    if (0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]! <= DARK) dark++;
  }
  return dark / count;
}

export async function darkShareOfImage(file: string): Promise<number> {
  const { data, info } = await sharp(file).resize(108, 192, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  return darkShare(data, info.channels);
}

export interface VideoFacts {
  durationMs: number;
  width: number;
  height: number;
  pixelFormat: string;
  colourSpace: string;
  audioMs: number | null;
}

export function parseProbe(json: string): VideoFacts {
  const probe = JSON.parse(json) as { streams?: Record<string, unknown>[]; format?: Record<string, unknown> };
  const video = probe.streams?.find((stream) => stream.codec_type === "video");
  const audio = probe.streams?.find((stream) => stream.codec_type === "audio");
  const ms = (value: unknown) => Math.round(Number(value) * 1000);
  const durationMs = ms(probe.format?.duration);
  if (!video || !(durationMs > 0)) throw new Error("the file has no video");
  return {
    durationMs,
    width: Number(video.width),
    height: Number(video.height),
    pixelFormat: String(video.pix_fmt),
    colourSpace: String(video.color_space),
    audioMs: audio ? ms(audio.duration) || 0 : null,
  };
}

export async function probeVideo(file: string, run: RunProgram = runProgram): Promise<VideoFacts> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]);
  return parseProbe(stdout);
}

/** Lengths of the black stretches that ffmpeg reports. */
export function parseBlackRuns(report: string): number[] {
  return [...report.matchAll(/black_duration:\s*([\d.]+)/g)].map((match) => Math.round(Number(match[1]) * 1000));
}

const MAX_BLACK_RUN_MS = 1500;
const MAX_BLACK_SHARE = 0.12;

/** Throws when the file should not be published. */
export async function verifyVideo(
  file: string,
  expected: { durationMs: number; needsAudio: boolean },
  run: RunProgram = runProgram,
): Promise<VideoFacts> {
  const facts = await probeVideo(file, run);
  const problems: string[] = [];
  if (Math.abs(facts.durationMs - expected.durationMs) > 500) {
    problems.push(`it is ${facts.durationMs} ms long instead of ${expected.durationMs} ms`);
  }
  if (expected.needsAudio && (facts.audioMs ?? 0) < 500) problems.push("it has no sound");
  if (facts.pixelFormat !== "yuv420p" || facts.colourSpace !== "bt709") {
    problems.push(`unexpected colours (${facts.pixelFormat}, ${facts.colourSpace})`);
  }
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-vf", "blackdetect=d=0.4:pic_th=0.98", "-an", "-f", "null", "-"]);
  const black = parseBlackRuns(stderr);
  const total = black.reduce((sum, ms) => sum + ms, 0);
  if (Math.max(0, ...black) >= MAX_BLACK_RUN_MS || total / facts.durationMs >= MAX_BLACK_SHARE) {
    problems.push(`${total} ms of it are black`);
  }
  if (problems.length > 0) throw new Error(`the rendered video failed its checks: ${problems.join("; ")}`);
  return facts;
}
