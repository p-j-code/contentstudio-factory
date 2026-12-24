// Scenes in, video out. Chrome draws every frame, ffmpeg turns them into an MP4.
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { envFlag, envNumber } from "../config.ts";
import { log } from "../log.ts";
import { runProgram } from "../process.ts";
import { DEFAULT_SCENE_MS, type AudioMix, type Brand, type Scene } from "../types.ts";
import { renderAudio } from "./audioGraph.ts";
import { openPage, withBrowser } from "./browser.ts";
import { STAGE_HEIGHT, STAGE_WIDTH, stageHtml } from "./stageScene.ts";
import { planShots } from "./subCuts.ts";
import { applyTransitions, frameFile, planTransitions, type Transition, type TransitionJob } from "./transitions.ts";
import { darkShareOfImage, MAX_DARK_SHARE, verifyVideo } from "./verifyOutput.ts";

export interface ExportOptions {
  audio?: AudioMix;
  fps?: number;
}

const INSERT_TRANSITIONS: Transition[] = ["punch", "slide", "whip"];

/** The length of each scene in whole frames. Rounding is carried over, so it never adds up. */
export function frameCounts(scenes: Scene[], fps: number): number[] {
  let ms = 0;
  let frames = 0;
  return scenes.map((scene) => {
    ms += scene.durationMs ?? DEFAULT_SCENE_MS;
    const end = Math.round((ms / 1000) * fps);
    const count = Math.max(1, end - frames);
    frames += count;
    return count;
  });
}

export async function exportReel(
  scenes: Scene[],
  brand: Brand,
  outFile: string,
  options: ExportOptions = {},
): Promise<{ frames: number; durationMs: number }> {
  if (scenes.length === 0) throw new Error("there are no scenes to render");
  const fps = options.fps ?? envNumber("RENDER_FPS", 30, 1, 60);
  const work = `${outFile}.work`;
  const framesDir = path.join(work, "frames");
  await rm(work, { recursive: true, force: true });
  await mkdir(framesDir, { recursive: true });

  const counts = frameCounts(scenes, fps);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const durationMs = Math.round((total / fps) * 1000);
  const inserts: TransitionJob[] = [];
  const startedAt = Date.now();

  try {
    await withBrowser(async (browser) => {
      const page = await openPage(browser, STAGE_WIDTH, STAGE_HEIGHT);
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => pageErrors.push(err instanceof Error ? err.message : String(err)));

      let sceneStart = 0;
      for (const [index, scene] of scenes.entries()) {
        const shots = planShots(scene, counts[index]!, fps);
        for (const [shotIndex, shot] of shots.entries()) {
          const shotFrame = sceneStart + shot.startFrame;
          if (shotIndex > 0) {
            inserts.push({
              type: INSERT_TRANSITIONS[(index + shotIndex) % INSERT_TRANSITIONS.length]!,
              firstFrame: shotFrame,
              frameCount: Math.min(5, Math.floor(shot.frameCount / 3)),
            });
          }
          const html = path.join(work, "scene.html");
          await writeFile(html, stageHtml(shot.scene, brand, index));
          await page.goto(pathToFileURL(html).href, { waitUntil: "load" });
          if (pageErrors.length > 0) throw new Error(`scene ${index + 1} could not be drawn: ${pageErrors[0]}`);
          await page.evaluate(`window.stage.ready()`);

          const middle = Math.floor(shot.frameCount / 2);
          for (let frame = 0; frame < shot.frameCount; frame++) {
            const ms = (((shot.usesSceneClock ? shot.startFrame : 0) + frame) / fps) * 1000;
            await page.evaluate(`window.stage.setTime(${ms})`);
            const file = frameFile(framesDir, shotFrame + frame);
            await page.screenshot({ path: file, type: "jpeg", quality: 92 });
            if (frame === middle) {
              const dark = await darkShareOfImage(file);
              if (dark > MAX_DARK_SHARE) {
                const message = `scene ${index + 1} is ${Math.round(dark * 100)}% black, it looks empty`;
                if (envFlag("RENDER_STRICT", false)) throw new Error(message);
                log.warn("render", message);
              }
            }
          }
        }
        sceneStart += counts[index]!;
        log.info("render", `scene ${index + 1} of ${scenes.length}`, { frames: counts[index], shots: shots.length });
      }
    });

    await applyTransitions(framesDir, [...planTransitions(scenes, counts, fps), ...inserts]);

    const soundFile = path.join(work, "sound.wav");
    const hasSound = options.audio ? await renderAudio(options.audio, soundFile) : false;
    // Chrome's frames are sRGB. Without the conversion and the tags, some players show pale colours.
    // The high bit rate leaves room for the platforms, which compress the file again.
    await runProgram("ffmpeg", [
      ...["-y", "-framerate", String(fps), "-i", path.join(framesDir, "%06d.jpg")],
      ...(hasSound ? ["-i", soundFile] : []),
      ...["-vf", `scale=${STAGE_WIDTH}:${STAGE_HEIGHT}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`],
      ...["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M"],
      ...["-profile:v", "high", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"],
      ...(hasSound ? ["-c:a", "aac", "-b:a", "192k"] : []),
      ...["-t", (durationMs / 1000).toFixed(3), "-movflags", "+faststart", outFile],
    ]);
    await verifyVideo(outFile, { durationMs, needsAudio: hasSound });
    log.info("render", "video finished", { frames: total, seconds: durationMs / 1000, tookSec: Math.round((Date.now() - startedAt) / 1000) });
    return { frames: total, durationMs };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
