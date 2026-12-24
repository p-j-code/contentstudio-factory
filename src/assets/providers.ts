// Pictures and footage from the official APIs of Pexels, Pixabay and Google. All three allow this use
// with a key of your own; read their terms before you publish.
import { env } from "../config.ts";
import { assertOk, entryFor, firstWorking, NoResultError, type ChainEntry } from "../ai/providerChain.ts";
import type { SourceType } from "../types.ts";

type Kind = Exclude<SourceType, "CARD">;
export interface FoundAsset {
  data: Buffer;
  provider: string;
}

const TIMEOUT_MS = 60_000;
const MAX_BYTES = 60 * 1024 * 1024;

/** Search results are taken in order, but not always the first one: two pieces on one topic differ. */
function choose<T>(results: T[] | undefined, seed: number): T {
  if (!results || results.length === 0) throw new NoResultError("nothing found");
  return results[seed % Math.min(results.length, 5)]!;
}

async function getJson<T>(url: URL, provider: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  await assertOk(res, provider);
  return (await res.json()) as T;
}

async function download(url: string | undefined, provider: string): Promise<Buffer> {
  if (!url) throw new Error(`${provider} sent no address for the file`);
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  await assertOk(res, provider);
  if (Number(res.headers.get("content-length")) > MAX_BYTES) throw new Error(`the file from ${provider} is too large`);
  return Buffer.from(await res.arrayBuffer());
}

const query = (base: string, params: Record<string, string>) => {
  const url = new URL(base);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url;
};

async function pexelsImage(phrase: string, seed: number, key: string): Promise<Buffer> {
  const url = query("https://api.pexels.com/v1/search", { query: phrase, orientation: "portrait", per_page: "10" });
  const data = await getJson<{ photos?: { src?: { portrait?: string; large2x?: string } }[] }>(url, "pexels", { authorization: key });
  const { src } = choose(data.photos, seed);
  return download(src?.large2x ?? src?.portrait, "pexels");
}

interface VideoFile {
  link?: string;
  url?: string;
  width?: number;
  height?: number;
}
/** The smallest upright file that fills the frame, else the largest one there is. */
export function bestVideoFile(files: VideoFile[]): VideoFile | undefined {
  const area = (file: VideoFile) => (file.width ?? 0) * (file.height ?? 0);
  const sorted = [...files].sort((a, b) => area(a) - area(b));
  return sorted.find((file) => (file.width ?? 0) >= 1080 && (file.height ?? 0) >= 1920) ?? sorted.at(-1);
}

async function pexelsVideo(phrase: string, seed: number, key: string): Promise<Buffer> {
  const url = query("https://api.pexels.com/videos/search", { query: phrase, orientation: "portrait", per_page: "10" });
  const data = await getJson<{ videos?: { video_files?: VideoFile[] }[] }>(url, "pexels", { authorization: key });
  return download(bestVideoFile(choose(data.videos, seed).video_files ?? [])?.link, "pexels");
}

async function pixabayImage(phrase: string, seed: number, key: string): Promise<Buffer> {
  const url = query("https://pixabay.com/api/", { key, q: phrase.slice(0, 100), image_type: "photo", orientation: "vertical", safesearch: "true" });
  const data = await getJson<{ hits?: { largeImageURL?: string }[] }>(url, "pixabay");
  return download(choose(data.hits, seed).largeImageURL, "pixabay");
}

async function pixabayVideo(phrase: string, seed: number, key: string): Promise<Buffer> {
  const url = query("https://pixabay.com/api/videos/", { key, q: phrase.slice(0, 100), safesearch: "true" });
  const data = await getJson<{ hits?: { videos?: Record<string, VideoFile> }[] }>(url, "pixabay");
  return download(bestVideoFile(Object.values(choose(data.hits, seed).videos ?? {}))?.url, "pixabay");
}

async function geminiImage(phrase: string, key: string): Promise<Buffer> {
  const model = env("GEMINI_IMAGE_MODEL") ?? "gemini-2.5-flash-image";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: [{ text: `Upright 9:16 photo, no text, no logos: ${phrase}` }] }] }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  await assertOk(res, "gemini");
  const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[] };
  const image = data.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData?.data;
  if (!image) throw new Error("gemini sent no image");
  return Buffer.from(image, "base64");
}

function entriesFor(kind: Kind, phrase: string, seed: number): ChainEntry<Buffer>[] {
  switch (kind) {
    case "STOCK-IMAGE":
      return [
        ...entryFor("stock-image", "pexels", "PEXELS_API_KEY", (key) => pexelsImage(phrase, seed, key)),
        ...entryFor("stock-image", "pixabay", "PIXABAY_API_KEY", (key) => pixabayImage(phrase, seed, key)),
      ];
    case "STOCK-VIDEO":
      return [
        ...entryFor("stock-video", "pexels", "PEXELS_API_KEY", (key) => pexelsVideo(phrase, seed, key)),
        ...entryFor("stock-video", "pixabay", "PIXABAY_API_KEY", (key) => pixabayVideo(phrase, seed, key)),
      ];
    case "AI-IMAGE":
      return entryFor("ai-image", "gemini", "GOOGLE_AI_API_KEY", (key) => geminiImage(phrase, key));
  }
}

/** The first file that a provider delivers, or null when there is none. */
export async function findAsset(kind: Kind, phrase: string, seed: number): Promise<FoundAsset | null> {
  const result = await firstWorking(entriesFor(kind, phrase, seed));
  return result && { data: result.value, provider: result.provider };
}
