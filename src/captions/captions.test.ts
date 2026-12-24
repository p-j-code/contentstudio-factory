import assert from "node:assert/strict";
import { test } from "node:test";
import { acme, scene } from "../testing.ts";
import { clip, finishCaptions, onScreenText, parseCaptions, writeCaptions } from "./captions.ts";

const brief = { topic: "Where to keep bread" };
const content = { scenes: [scene({ textOverlay: "Cool ; Bag | it" })] };

test("the blocks of an answer are found, unknown and empty ones are ignored", () => {
  const blocks = parseCaptions("===INSTAGRAM===\nHello\nthere\n\n===TIKTOK===\nno\n===FACEBOOK===\n\n===TELEGRAM===\nShort");
  assert.deepEqual(blocks, { instagram: "Hello\nthere", telegram: "Short" });
});

test("text is shortened at a word", () => {
  assert.equal(clip("Keep the bread on the shelf", 20), "Keep the bread on…");
  assert.equal(clip("Short", 20), "Short");
});

test("limits are enforced, whatever the model wrote", () => {
  const long = "word ".repeat(2000);
  const captions = finishCaptions({ instagram: long, youtube_title: `${long}#tag`, telegram: long }, brief, content, acme());
  const length = (platform: string) => captions.perPlatform.find((entry) => entry.platform === platform)!.text.length;
  assert.ok(length("instagram") <= 1900);
  assert.ok(length("youtube_title") <= 60);
  assert.ok(length("telegram") <= 200);
});

test("hashtags move out of the text, without repeats", () => {
  const captions = finishCaptions({ instagram: "Keep it cool #Bread\nHASHTAGS: #bread #PuneBakers" }, brief, content, acme());
  assert.equal(captions.text, "Keep it cool");
  assert.deepEqual(captions.hashtags, ["#bread", "#punebakers"]);
});

test("the text on screen is readable without the separators", () => {
  assert.deepEqual(onScreenText(content), ["Cool, Bag, it"]);
});

test("if no model answers, the captions come from the text on screen", async () => {
  const captions = await writeCaptions(brief, "REEL", content, acme(), { run: async () => { throw new Error("offline"); } });
  assert.match(captions.text, /Where to keep bread/);
  assert.equal(captions.perPlatform.length, 6);
  assert.ok(captions.hashtags.length > 0);
});
