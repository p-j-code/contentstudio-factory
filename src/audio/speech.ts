// Turns the spoken line of each scene into a sound file and measures how long it is.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env, providerMode } from "../config.ts";
import { errorText, log } from "../log.ts";
import { runProgram } from "../process.ts";
import type { Brand, Scene, VoiceClip, VoiceTrack } from "../types.ts";

/** An English voice returns no sound at all for Devanagari text, so the voice follows the script. */
export function voiceFor(voice: Brand["voice"], line: string): string {
  const language = /[\u0900-\u097F]/.test(line) ? "hi" : "en";
  return voice.byLanguage?.[language] ?? voice.voiceId;
}

/** True for an ID3 tag or an MPEG frame header. */
export function looksLikeMp3(data: Buffer): boolean {
  return data.length >= 4 && (data.toString("latin1", 0, 3) === "ID3" || (data[0] === 0xff && (data[1]! & 0xe0) === 0xe0));
}

/**
 * The MP3 inside an answer, or null. Speech proxies send either the file itself or JSON with the file
 * in base64. Saving JSON as an .mp3 would only fail much later, when the video is put together, and
 * take the sound of every other scene with it.
 */
export function mp3From(body: Buffer): Buffer | null {
  if (looksLikeMp3(body)) return body;
  try {
    const json = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
    const encoded = [json.audio, json.audioContent, json.data].find((value) => typeof value === "string");
    const decoded = Buffer.from(String(encoded ?? ""), "base64");
    return looksLikeMp3(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export async function audioDurationMs(file: string): Promise<number> {
  const { stdout } = await runProgram("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const ms = Math.round(Number(stdout.trim()) * 1000);
  if (!(ms > 0)) throw new Error("the sound file is empty");
  return ms;
}

type Speak = (line: string, voiceId: string, file: string) => Promise<void>;

const speakLive: Speak = async (line, voiceId, file) => {
  const url = env("TTS_PROXY_URL");
  if (!url) throw new Error("TTS_PROXY_URL is not set");
  const res = await fetch(`${url.replace(/\/$/, "")}/api/tts-proxy`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: line, voiceId }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`the speech service answered ${res.status}`);
  const mp3 = mp3From(Buffer.from(await res.arrayBuffer()));
  if (!mp3) throw new Error("the speech service sent no usable MP3");
  await writeFile(file, mp3);
};

/** A quiet hum, one swell per word and as long as the words would take. Nobody speaks in mock mode. */
const speakMock: Speak = async (line, _voiceId, file) => {
  const words = line.split(/\s+/).filter(Boolean).length;
  const seconds = Math.max(0.8, words * 0.36).toFixed(2);
  await runProgram("ffmpeg", [
    ...["-y", "-f", "lavfi", "-i", `sine=frequency=196:duration=${seconds}`],
    ...["-af", `tremolo=f=2.78:d=0.9,lowpass=f=700,volume=0.35`, "-c:a", "libmp3lame", file],
  ]);
};

/**
 * One clip per scene that has a spoken line. A line that fails is left out: whether the rest is still
 * worth publishing is decided in one place, see `assertEnoughVoice`.
 */
export async function synthesizeVoice(
  scenes: Scene[],
  brand: Brand,
  dir: string,
  deps: { speak?: Speak; measure?: typeof audioDurationMs } = {},
): Promise<VoiceTrack> {
  const live = providerMode() === "live";
  const speak = deps.speak ?? (live ? speakLive : speakMock);
  const measure = deps.measure ?? audioDurationMs;
  await mkdir(dir, { recursive: true });

  const clips: VoiceClip[] = [];
  for (const [index, scene] of scenes.entries()) {
    const line = scene.audioSync?.trim();
    if (!line) continue;
    const file = path.join(dir, `voice_${index + 1}.mp3`);
    try {
      await speak(line, voiceFor(brand.voice, line), file);
      clips.push({ index, file, durationMs: await measure(file) });
    } catch (err) {
      log.warn("audio", `scene ${index + 1} has no voice`, { error: errorText(err) });
    }
  }
  return { provider: live ? "proxy" : "mock", voiceId: brand.voice.voiceId, clips };
}

export class SilentAudioError extends Error {
  override name = "SilentAudioError";
}

/** Below this share of spoken scenes a video counts as broken. */
const MIN_VOICE_SHARE = 0.5;

/**
 * When the speech service is down, every step still succeeds and the result is a silent video that
 * looks fine in every log. So the piece stops here, and a retry carries on from this step.
 */
export function assertEnoughVoice(scenes: Scene[], voice: VoiceTrack): void {
  const spoken = scenes.filter((scene) => scene.audioSync?.trim()).length;
  if (spoken === 0 || voice.clips.length / spoken >= MIN_VOICE_SHARE) return;
  throw new SilentAudioError(
    `only ${voice.clips.length} of ${spoken} spoken scenes have a voice. Check the speech service (TTS_PROXY_URL), then retry`,
  );
}
