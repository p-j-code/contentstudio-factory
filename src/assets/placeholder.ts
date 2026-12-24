// Pictures and footage for mock mode, made on the spot: soft shapes in the brand's colours. The same
// search phrase always gives the same picture. The word "placeholder" is part of it, so that nobody
// mistakes it for a photo and publishes it.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { runProgram } from "../process.ts";
import type { BrandTheme } from "../types.ts";

export async function placeholderImage(phrase: string, theme: BrandTheme, file: string): Promise<string> {
  const bytes = createHash("sha256").update(phrase).digest();
  const at = (index: number, range: number) => (bytes[index]! / 255) * range;
  const shapes = Array.from({ length: 5 }, (_, index) => {
    const fill = index % 2 ? theme.accent : theme.paper;
    return `<circle cx="${at(index * 3, 1080).toFixed(0)}" cy="${at(index * 3 + 1, 1920).toFixed(0)}" r="${(180 + at(index * 3 + 2, 360)).toFixed(0)}" fill="${fill}" opacity="${(0.25 + index * 0.08).toFixed(2)}"/>`;
  }).join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${theme.accent}"/><stop offset="1" stop-color="${theme.primary}"/></linearGradient>` +
    `<filter id="b"><feGaussianBlur stdDeviation="38"/></filter></defs><rect width="1080" height="1920" fill="url(#g)"/>` +
    `<g filter="url(#b)">${shapes}</g>` +
    `<text x="540" y="960" text-anchor="middle" font-family="sans-serif" font-size="34" letter-spacing="8" fill="${theme.paper}" opacity="0.8">PLACEHOLDER</text></svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toFile(file);
  return file;
}

/** A three-second clip that pans over the placeholder picture, so the video path is really used. */
export async function placeholderVideo(phrase: string, theme: BrandTheme, file: string): Promise<string> {
  const still = `${file}.jpg`;
  await placeholderImage(phrase, theme, still);
  await runProgram("ffmpeg", [
    ...["-y", "-loop", "1", "-framerate", "30", "-t", "3", "-i", still],
    ...["-vf", "scale=1296:2304,crop=1080:1920:x='(iw-ow)*t/3':y='(ih-oh)*t/3',format=yuv420p"],
    ...["-c:v", "libx264", "-preset", "veryfast", "-g", "15", "-movflags", "+faststart", file],
  ]);
  return file;
}
