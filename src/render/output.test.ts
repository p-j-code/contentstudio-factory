import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import sharp from "sharp";
import type { RunProgram } from "../process.ts";
import { scene, tempDir } from "../testing.ts";
import type { AudioMix } from "../types.ts";
import { buildAudioGraph } from "./audioGraph.ts";
import { applyTransitions, frameFile, mixFrames, planTransitions, TRANSITIONS } from "./transitions.ts";
import { darkShare, parseBlackRuns, verifyVideo } from "./verifyOutput.ts";

const size = { width: 60, height: 100 };
const colour = (background: string) => sharp({ create: { ...size, channels: 3, background } }).jpeg().toBuffer();
const average = async (image: Buffer) => (await sharp(image).stats()).channels.map((channel) => Math.round(channel.mean));

const mix = (over: Partial<AudioMix> = {}): AudioMix => ({
  totalMs: 10_000,
  voice: [{ file: "voice.mp3", offsetMs: 500, durationMs: 2000 }],
  effects: [{ file: "click.mp3", volume: 0.2, offsetMs: 3000 }],
  music: { id: "warm", file: "bed.mp3", volume: 0.26, fadeInMs: 800, fadeOutMs: 1800, trimMs: 100 },
  ...over,
});

test("transitions stay inside the new scene", () => {
  const scenes = [scene(), scene({ transition: "whip" }), scene({ transition: "cut" }), scene({ transition: "zoom" })];
  assert.deepEqual(planTransitions(scenes, [90, 90, 90, 9], 30), [
    { type: "whip", firstFrame: 90, frameCount: 8 },
    { type: "zoom", firstFrame: 270, frameCount: 3 },
  ]);
});

test("there is no white flash in the first second and a half", () => {
  const [job] = planTransitions([scene(), scene({ transition: "punch" })], [30, 90], 30);
  assert.equal(job!.type, "fade");
});

test("every transition keeps the size of the frame", async () => {
  const [before, after] = [await colour("#c00000"), await colour("#0000c0")];
  for (const type of TRANSITIONS) {
    for (const t of [0.1, 0.5, 0.95]) {
      const { width, height } = await sharp(await mixFrames(before, after, type, t, { ...size, first: t === 0.1 })).metadata();
      assert.deepEqual({ width, height }, size, `${type} at ${t}`);
    }
  }
});

test("a fade goes from the old picture to the new one", async () => {
  const [before, after] = [await colour("#c00000"), await colour("#0000c0")];
  const red = async (t: number) => (await average(await mixFrames(before, after, "fade", t, { ...size, first: false })))[0]!;
  const [early, late] = [await red(0.1), await red(0.9)];
  assert.ok(early > 140 && late < 50, `${early} → ${late}`);
});

test("a missing frame leaves a hard cut instead of stopping the render", async () => {
  const dir = tempDir();
  writeFileSync(frameFile(dir, 1), await colour("#0000c0"));
  assert.equal(await applyTransitions(dir, [{ type: "fade", firstFrame: 1, frameCount: 2 }]), 0);
});

test("the music gets quieter while someone speaks", () => {
  const graph = buildAudioGraph(mix())!;
  assert.deepEqual(graph.inputs, ["voice.mp3", "click.mp3", "bed.mp3"]);
  assert.match(graph.filter, /\[music\]\[control\]sidechaincompress/);
  assert.match(graph.filter, /adelay=500:all=1\[voice0\]/);
  assert.match(graph.filter, /loudnorm=I=-14/);
});

test("the sound works without music, without a voice, and not at all", () => {
  assert.doesNotMatch(buildAudioGraph(mix({ music: undefined }))!.filter, /sidechain/);
  assert.match(buildAudioGraph(mix({ voice: [], effects: [] }))!.filter, /\[music\]anull/);
  assert.equal(buildAudioGraph(mix({ voice: [], effects: [], music: undefined })), null);
});

test("each label in the sound graph is made once and used once", () => {
  const labels = buildAudioGraph(mix())!.filter.match(/\[(?!\d+:a\])[a-z]+\d*\]/g)!;
  for (const label of new Set(labels)) {
    assert.equal(labels.filter((other) => other === label).length, label === "[out]" ? 1 : 2, label);
  }
});

test("dark pixels are counted", () => {
  assert.equal(darkShare(new Uint8Array([0, 0, 0, 255, 255, 255]), 3), 0.5);
  assert.deepEqual(parseBlackRuns("black_start:0 black_end:1.5 black_duration:1.5\nblack_duration:0.4"), [1500, 400]);
});

/** Stands in for ffprobe and ffmpeg. */
const tools = (over: { duration?: string; sound?: boolean; colour?: string; black?: string } = {}): RunProgram => async (command) =>
  command === "ffprobe"
    ? {
        stdout: JSON.stringify({
          format: { duration: over.duration ?? "10" },
          streams: [
            { codec_type: "video", width: 1080, height: 1920, pix_fmt: "yuv420p", color_space: over.colour ?? "bt709" },
            ...(over.sound === false ? [] : [{ codec_type: "audio", duration: "10" }]),
          ],
        }),
        stderr: "",
      }
    : { stdout: "", stderr: over.black ?? "" };

test("a video that is wrong is never handed over", async () => {
  const expected = { durationMs: 10_000, needsAudio: true };
  assert.equal((await verifyVideo("a.mp4", expected, tools())).width, 1080);
  await assert.rejects(verifyVideo("a.mp4", expected, tools({ duration: "8" })), /8000 ms long/);
  await assert.rejects(verifyVideo("a.mp4", expected, tools({ sound: false })), /no sound/);
  await assert.rejects(verifyVideo("a.mp4", expected, tools({ colour: "bt601" })), /unexpected colours/);
  await assert.rejects(verifyVideo("a.mp4", expected, tools({ black: "black_duration:2.0" })), /2000 ms of it are black/);
});
