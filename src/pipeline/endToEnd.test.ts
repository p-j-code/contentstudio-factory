// The real thing in mock mode: Chrome draws, ffmpeg encodes, zip packs. Few frames per second keep
// it short. Everything is written to a temporary folder.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import puppeteer from "puppeteer";
import sharp from "sharp";
import { config } from "../config.ts";
import { runProgram } from "../process.ts";
import { probeVideo } from "../render/verifyOutput.ts";
import { createPieceStore } from "../state/pieces.ts";
import { memoryDb, tempDir, withEnv } from "../testing.ts";
import type { Format } from "../types.ts";
import { runPiece } from "./pipeline.ts";

const chrome = config.chromePath() ?? (await puppeteer.executablePath());
// On a build server a missing browser has to fail. On a laptop it may be missing on purpose.
const skip = !existsSync(chrome) && !process.env.CI ? "Chrome is not installed (npx puppeteer browsers install chrome)" : false;

async function make(t: { after(fn: () => void): void }, format: Format) {
  const contentRoot = tempDir();
  withEnv(t, { AI_PROVIDER_MODE: "mock", OUTPUT_ROOT: tempDir(), CONTENT_ROOT: contentRoot, FACTORY_DB_PATH: ":memory:", RENDER_FPS: "3" });
  const pieces = createPieceStore(memoryDb());
  const id = pieces.create({ brandId: "acme", format, topic: "Where to keep bread", autonomy: "SILENT" });
  const piece = await runPiece(id, {}, { pieces });
  assert.equal(piece.status, "posted");
  assert.deepEqual(readdirSync(path.join(contentRoot, "PENDING")), [`acme__${id}.zip`]);
  const { stdout } = await runProgram("unzip", ["-Z1", piece.shippedZip!]);
  return { piece, files: stdout.split("\n").map((name) => name.split("/").slice(1).join("/")).filter(Boolean) };
}

test("a carousel goes from a topic to a folder for the poster", { skip }, async (t) => {
  const { piece, files } = await make(t, "CAROUSEL");
  assert.ok(files.includes("_metadata.json") && files.includes("card_1.png") && files.includes("captions/instagram.txt"));
  const { width, height } = await sharp(piece.outputs[0]!.file).metadata();
  assert.deepEqual([width, height], [1080, 1350]);
});

test("a reel goes from a topic to a folder for the poster", { skip }, async (t) => {
  const { piece, files } = await make(t, "REEL");
  assert.ok(files.includes("video.mp4") && files.includes("thumbnail.png"));
  const facts = await probeVideo(piece.outputs.find((output) => output.kind === "reel")!.file);
  assert.deepEqual([facts.width, facts.height], [1080, 1920]);
  assert.ok(Math.abs(facts.durationMs - piece.audioMix!.totalMs) < 500);
  assert.ok(facts.audioMs! > 20_000);
});
