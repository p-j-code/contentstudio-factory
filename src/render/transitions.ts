// Transitions are drawn after the frames were captured: the first frames of a scene are mixed with
// the last frame of the scene before it. The number of frames does not change, so sound and picture
// stay together. If a frame cannot be mixed, it simply stays a hard cut.
import path from "node:path";
import sharp from "sharp";
import { errorText, log } from "../log.ts";
import type { Scene } from "../types.ts";
import { clamp01, easeOut, easeOutBack } from "./easing.ts";

/** What the deriver may ask for. `cut` stays a hard cut. */
export const TRANSITIONS = ["cut", "fade", "slide", "whip", "punch", "zoom", "pop", "reveal"] as const;
export type Transition = (typeof TRANSITIONS)[number];
export const isTransition = (value: unknown): value is Transition =>
  (TRANSITIONS as readonly unknown[]).includes(value);

export interface TransitionJob {
  type: Transition;
  /** First frame of the new scene. */
  firstFrame: number;
  frameCount: number;
}

const WINDOW_SEC = 0.27;
const JPEG = { quality: 92 };

export const frameFile = (dir: string, frame: number) => path.join(dir, `${String(frame).padStart(6, "0")}.jpg`);

/** One job per change of scene. `scene.transition` says how to arrive at that scene. */
export function planTransitions(scenes: Scene[], sceneFrames: number[], fps: number): TransitionJob[] {
  const jobs: TransitionJob[] = [];
  let firstFrame = 0;
  scenes.forEach((scene, index) => {
    const frames = sceneFrames[index]!;
    if (index > 0) {
      let type: Transition = isTransition(scene.transition) ? scene.transition : "cut";
      // A white flash in the first second and a half looks like a fault.
      if (type === "punch" && firstFrame / fps < 1.5) type = "fade";
      const frameCount = Math.min(Math.round(WINDOW_SEC * fps), Math.floor(frames / 3));
      if (type !== "cut" && frameCount >= 2) jobs.push({ type, firstFrame, frameCount });
    }
    firstFrame += frames;
  });
  return jobs;
}

/** Mix the last frame of the old scene with a frame of the new one. `t` runs from 0 to 1. */
export async function mixFrames(
  before: Buffer,
  after: Buffer,
  type: Transition,
  t: number,
  { width, height, first }: { width: number; height: number; first: boolean },
): Promise<Buffer> {
  const faded = (image: Buffer, alpha: number) => sharp(image).ensureAlpha(clamp01(alpha)).png().toBuffer();
  switch (type) {
    case "cut":
      return after;
    case "fade":
      return sharp(after).composite([{ input: await faded(before, 1 - t) }]).jpeg(JPEG).toBuffer();
    case "slide":
      return sharp(before)
        .composite([{ input: after, left: Math.round(width * (1 - easeOut(t))), top: 0 }])
        .jpeg(JPEG)
        .toBuffer();
    case "whip": {
      const progress = 1 - Math.pow(1 - clamp01(t), 5);
      const shift = Math.round(width * progress);
      const moved = await sharp({ create: { width, height, channels: 3, background: "#000000" } })
        .composite([
          { input: before, left: -shift, top: 0 },
          { input: after, left: width - shift, top: 0 },
        ])
        .jpeg(JPEG)
        .toBuffer();
      const blur = 10 * (1 - progress);
      return blur < 0.5 ? moved : sharp(moved).blur(blur).jpeg(JPEG).toBuffer();
    }
    case "punch":
    case "zoom": {
      const scale = 1 + 0.18 * (1 - easeOut(t));
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
      const layers = [{ input: await faded(before, 0.85 * Math.pow(1 - clamp01(t), 2)) }];
      if (type === "punch" && first) {
        // Exactly one flash frame. Two already read as a white screen.
        const flash = { r: 255, g: 255, b: 255, alpha: 0.3 };
        layers.push({ input: await sharp({ create: { width, height, channels: 4, background: flash } }).png().toBuffer() });
      }
      const zoomed = await sharp(after)
        .resize(w, h)
        .extract({ left: Math.floor((w - width) / 2), top: Math.floor((h - height) / 2), width, height })
        .png()
        .toBuffer();
      return sharp(zoomed).composite(layers).jpeg(JPEG).toBuffer();
    }
    case "pop": {
      const scale = 0.88 + 0.12 * easeOutBack(t);
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
      const resized = sharp(after).resize(w, h);
      if (scale >= 1) {
        return resized
          .extract({ left: Math.floor((w - width) / 2), top: Math.floor((h - height) / 2), width, height })
          .jpeg(JPEG)
          .toBuffer();
      }
      const small = await resized.png().toBuffer();
      return sharp(before)
        .composite([{ input: small, left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2) }])
        .jpeg(JPEG)
        .toBuffer();
    }
    case "reveal": {
      const visible = Math.max(1, Math.round(height * easeOut(t)));
      const strip = await sharp(after).extract({ left: 0, top: 0, width, height: visible }).png().toBuffer();
      return sharp(before).composite([{ input: strip, left: 0, top: 0 }]).jpeg(JPEG).toBuffer();
    }
  }
}

/** Rewrite the captured frames in place. Returns how many were mixed. */
export async function applyTransitions(framesDir: string, jobs: TransitionJob[]): Promise<number> {
  let mixed = 0;
  for (const job of jobs) {
    try {
      const before = await sharp(frameFile(framesDir, job.firstFrame - 1)).toBuffer();
      const { width, height } = await sharp(before).metadata();
      for (let offset = 0; offset < job.frameCount; offset++) {
        const file = frameFile(framesDir, job.firstFrame + offset);
        const after = await sharp(file).toBuffer();
        const t = (offset + 1) / (job.frameCount + 1);
        const frame = await mixFrames(before, after, job.type, t, { width, height, first: offset === 0 });
        await sharp(frame).jpeg({ quality: 95 }).toFile(file);
        mixed++;
      }
    } catch (err) {
      log.warn("render", `${job.type} transition stays a hard cut`, { frame: job.firstFrame, error: errorText(err) });
    }
  }
  return mixed;
}
