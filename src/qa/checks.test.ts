import assert from "node:assert/strict";
import { test } from "node:test";
import { captions, piece, scene, withEnv } from "../testing.ts";
import { checkPiece } from "./checks.ts";

const noCaption = (platform: string) => {
  const all = captions();
  return { ...all, perPlatform: all.perPlatform.filter((entry) => entry.platform !== platform) };
};

test("a complete piece passes", () => {
  assert.deepEqual(checkPiece(piece()), { pass: true, issues: [], warnings: [] });
});

test("scenes that would show nothing are found", () => {
  const scenes = [scene({ textOverlay: "Why?", sources: [{ slot: "primary", type: "STOCK-IMAGE" }] }), scene({ textOverlay: " " })];
  assert.deepEqual(checkPiece(piece({ content: { scenes } })).issues, ["scene 1 has a source without a file or a card", "scene 2 is a card without text"]);
  assert.deepEqual(checkPiece(piece({ content: undefined })).issues, ["there are no scenes"]);
});

test("carousels need two to ten cards with headlines and pictures", () => {
  const issues = (cards: object[]) => checkPiece(piece({ format: "CAROUSEL", content: { cards: cards as never } })).issues;
  assert.match(issues([{ layout: "centered", headline: "One" }])[0]!, /at least two/);
  assert.deepEqual(issues([{ layout: "centered", headline: "" }, { layout: "image-bg", headline: "Two" }]), ["card 1 has no headline", "card 2 has no picture"]);
});

test("only the platforms that the piece goes to need a caption", () => {
  assert.deepEqual(checkPiece(piece({ captions: noCaption("youtube_title") })).issues, ["no caption for youtube_title"]);
  assert.equal(checkPiece(piece({ captions: noCaption("youtube_title"), publish: { platforms: ["ig"] } })).pass, true);
});

test("a weak opening is a warning, unless the owner is strict about unattended posts", (t) => {
  const weak = { content: { scenes: [scene({ textOverlay: "Our bread" })] } };
  assert.match(checkPiece(piece(weak)).warnings[0]!, /opening is weak/);
  withEnv(t, { FACTORY_HOOK_GATE_BLOCKING: "1" });
  assert.equal(checkPiece(piece(weak)).pass, true);
  assert.equal(checkPiece(piece({ ...weak, autonomy: "SILENT" })).pass, false);
});
