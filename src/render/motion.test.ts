import assert from "node:assert/strict";
import { test } from "node:test";
import { wordTimings } from "../audio/timing.ts";
import { acme, scene } from "../testing.ts";
import { cameraAt, cameraFor, keyWordIndex } from "./camera.ts";
import { captionReserve, captionStyle, chunkCaptionWords, drawCaption } from "./captionBand.ts";
import { clamp01, easeInOut, easeOut, easeOutBack, pulse, spring } from "./easing.ts";
import { frameCounts } from "./exportReel.ts";
import { planShots } from "./subCuts.ts";

const words = (line: string, ms = 4000) => wordTimings(line, ms);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

test("every curve starts at 0 and ends at 1", () => {
  for (const curve of [easeOut, easeInOut, easeOutBack, spring]) {
    assert.ok(Math.abs(curve(0)) < 1e-9, curve.name);
    assert.ok(Math.abs(curve(1) - 1) < 1e-9, curve.name);
  }
  assert.equal(clamp01(Number.NaN), 0);
  assert.deepEqual([pulse(0.5, 0.5, 0.1), pulse(0.7, 0.5, 0.1)], [1, 0]);
});

test("the camera never shows the edge of the picture", () => {
  for (let index = 0; index < 6; index++) {
    const move = cameraFor(scene({ sources: [{ slot: "primary", type: "STOCK-IMAGE", imagePath: "a.jpg" }], captionWords: words("Weigh 500 grams") }), index);
    for (let p = 0; p <= 1; p += 0.05) {
      const { scale, x, y } = cameraAt(move, p);
      const margin = (scale - 1) * 50 + 1e-9;
      assert.ok(scale >= 1 && Math.abs(x) <= margin && Math.abs(y) <= margin, `scene ${index} at ${p}`);
    }
  }
});

test("neighbouring scenes pan in opposite directions", () => {
  const [a, b] = [cameraFor(scene(), 0), cameraFor(scene(), 1)];
  assert.ok(a.panX * b.panX < 0);
});

test("the push falls on a number, else a strong word, else the longest word", () => {
  const key = (line: string) => line.split(" ")[keyWordIndex(words(line))];
  assert.equal(key("never waste 40 loaves"), "40");
  assert.equal(key("you should never refrigerate"), "never");
  assert.equal(key("put it in the refrigerator"), "refrigerator");
  assert.equal(key("it is on the top"), undefined);
});

test("captions show a few words at a time and lose none", () => {
  const list = words("Let the loaf cool completely and then keep it in a paper bag on the shelf", 6000);
  const chunks = chunkCaptionWords(list);
  assert.equal(chunks[0]!.from, 0);
  assert.equal(chunks.at(-1)!.to, list.length);
  chunks.slice(1).forEach((chunk, index) => {
    assert.equal(chunk.from, chunks[index]!.to);
    assert.equal(chunk.startMs, chunks[index]!.endMs);
  });
  assert.ok(chunks.every((chunk) => chunk.to - chunk.from <= 6));
});

test("captions escape the text and mark the spoken word", () => {
  const list = words("<b> & crumbs");
  const { theme } = acme();
  const html = drawCaption(
    { words: list, chunks: chunkCaptionWords(list), keyWord: -1, style: captionStyle(theme), font: theme.fontCaption, accent: theme.accent },
    list[2]!.startMs + 1,
  );
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /&amp;/);
  assert.match(html, new RegExp(`color:${theme.accent};[^>]*>crumbs`));
});

test("cards leave room for the caption, with or without a box", () => {
  const { theme } = acme();
  for (const bright of [false, true]) {
    const style = captionStyle(theme, bright);
    assert.ok(captionReserve(style) > style.bottom + style.fontSize);
  }
});

test("rounding to whole frames does not add up", () => {
  const scenes = Array.from({ length: 30 }, () => scene({ durationMs: 1017 }));
  const counts = frameCounts(scenes, 30);
  assert.equal(sum(counts), Math.round(30 * 1.017 * 30));
});

test("a long picture scene is cut into shots with the same number of frames", () => {
  const long = scene({
    sources: [{ slot: "primary", type: "STOCK-VIDEO", videoPath: "a.mp4" }],
    textOverlay: "Weigh the flour | every time",
    audioSync: "Weigh your flour, because a cup can be 30% off from one day to the next.",
    captionWords: words("Weigh your flour, because a cup can be 30% off from one day to the next.", 6500),
  });
  const shots = planShots(long, 200, 30);
  assert.equal(shots.length, 5);
  assert.equal(sum(shots.map((shot) => shot.frameCount)), 200);
  assert.deepEqual(shots.map((shot) => shot.scene.sources[0]!.cardId), [undefined, "big-number", undefined, "headline", undefined]);
  assert.match(shots[1]!.scene.textOverlay!, /^30% \|/);
  shots.slice(1).forEach((shot, index) => assert.equal(shot.startFrame, shots[index]!.startFrame + shots[index]!.frameCount));
  // The words of an insert run on its own clock.
  assert.ok(shots[1]!.scene.captionWords![0]!.startMs < 0);
});

test("short scenes and cards stay in one piece", () => {
  assert.equal(planShots(scene({ sources: [{ slot: "primary", type: "STOCK-VIDEO", videoPath: "a.mp4" }] }), 90, 30).length, 1);
  assert.equal(planShots(scene(), 300, 30).length, 1);
});
