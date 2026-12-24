import assert from "node:assert/strict";
import { test } from "node:test";
import type { PromptInput, RunPrompt } from "../ai/text.ts";
import { runPrompt } from "../ai/text.ts";
import { acme, scene, withEnv } from "../testing.ts";
import { parsePlan, shorten } from "./ask.ts";
import { deriveCarousel, parseCards } from "./carousel.ts";
import { HOOK_READY, hookScore } from "./hook.ts";
import { derive } from "./index.ts";
import { deriveReel, monotony, parseScenes } from "./reel.ts";
import { parseFrames } from "./story.ts";

const brief = { topic: "Where to keep bread", pillar: "education" };
/** Answers each prompt with the next text in its list. */
function model(...answers: unknown[]): { run: RunPrompt; asked: PromptInput[] } {
  const asked: PromptInput[] = [];
  const run: RunPrompt = async (input) => {
    const answer = answers[asked.length] ?? "";
    asked.push(input);
    return { text: typeof answer === "string" ? answer : JSON.stringify(answer), provider: "test", model: "test", inputTokens: 1, outputTokens: 1 };
  };
  return { run, asked };
}
const card = (id: string, textOverlay: string, transition = "cut") => ({
  sources: [{ type: "CARD", assetDetails: `card:${id}` }],
  textOverlay,
  transition,
  audioSync: "Weigh the flour before you bake.",
});
const goodDraft = [
  card("hook-stamp", "STOP! | Why is your bread stale?"),
  { ...card("headline", "Cold makes bread firm", "whip"), sources: [{ type: "STOCK-IMAGE", assetDetails: "bread" }] },
  card("checklist", "Cool ; Bag ; Freeze", "slide"),
  card("offer", "Bake what you sell ; Try Acme", "zoom"),
];

test("a question or a number makes a stronger opening than a greeting", () => {
  assert.ok(hookScore("Why does bread go stale in the fridge?") >= HOOK_READY);
  assert.equal(hookScore("In this video we talk about bread"), 0);
  assert.equal(hookScore(""), 0);
  // "how" is a strong word, "show" is not.
  assert.ok(hookScore("how bakers save flour") > hookScore("show bakers their flour"));
});

test("a long line is cut at the end of a sentence if there is one", () => {
  assert.equal(shorten("Keep it on the shelf. It stays soft there for the whole day", 7), "Keep it on the shelf.");
  assert.equal(shorten("one two three four five", 3), "one two three.");
  assert.equal(shorten("short line", 5), "short line");
});

test("an unusable plan is replaced by the standard outline", () => {
  const fallback = [{ role: "hook", intent: "" }];
  assert.equal(parsePlan("sorry", "scenes", fallback), fallback);
  assert.equal(parsePlan('{"scenes": [{"beat": "hook"}, {"beat": "cta", "intent": "ask"}]}', "scenes", fallback)[1]!.intent, "ask");
});

test("scenes from the model are repaired, not trusted", () => {
  const [first, second, third] = parseScenes(
    JSON.stringify([
      { composition: "HOLOGRAM", durationMs: 99_999, transition: "explode", sources: [{ type: "TELEPORT", assetDetails: "x" }] },
      { composition: "SPLIT-VIEW", sources: [{ type: "CARD" }, { type: "STOCK-IMAGE", assetDetails: "loaf" }] },
      { composition: "SPLIT-VIEW", sources: [{ type: "STOCK-IMAGE", assetDetails: "a" }, { type: "STOCK-IMAGE", assetDetails: "b" }] },
    ]),
  );
  assert.deepEqual([first!.composition, first!.durationMs, first!.transition, first!.sources[0]!.type], ["SOLO", 10_000, "cut", "CARD"]);
  assert.equal(second!.composition, "SOLO", "a card has no place in a split view");
  assert.equal(third!.composition, "SPLIT-VIEW");
});

test("monotonous storyboards are recognised", () => {
  const cardOnly = [1, 2, 3, 4].map(() => scene({ sources: [{ slot: "primary", type: "CARD", assetDetails: "card:headline" }] }));
  assert.match(monotony(cardOnly)!, /photo or a video/);
  assert.equal(monotony(parseScenes(JSON.stringify(goodDraft))), null);
  assert.equal(monotony(cardOnly.slice(0, 2)), null);
});

test("a weak first draft gets one second chance, and the reason is given", async () => {
  const flat = [card("headline", "Today we talk about bread"), ...goodDraft.slice(1)];
  const { run, asked } = model({}, flat, goodDraft);
  const { scenes } = await deriveReel(brief, acme(), { run });
  assert.equal(asked.length, 3);
  assert.match(asked[2]!.prompt, /scene 1 is too flat/);
  assert.match(scenes[0]!.textOverlay!, /stale/);
});

test("a worse second draft is thrown away", async () => {
  const repeated = [goodDraft[0], goodDraft[1], goodDraft[2], goodDraft[2]];
  const { run } = model({}, repeated, "I cannot do that");
  const { scenes } = await deriveReel(brief, acme(), { run });
  assert.equal(scenes.length, 4);
});

test("no usable scenes is an error, not an empty video", async () => {
  await assert.rejects(deriveReel(brief, acme(), { run: model({}, "no", "no").run }), /no usable scenes/);
});

test("a chart without real numbers becomes a list", () => {
  const [fake, real] = parseCards(
    JSON.stringify([
      { layout: "data-panel", headline: "1. How to start", body: "1:Mix|1:Bake" },
      { layout: "data-panel", headline: "Loaves sold", body: "40:Monday|95:Friday" },
    ]),
  );
  assert.deepEqual([fake!.layout, fake!.headline, fake!.body], ["list-numbered", "How to start", "Mix\nBake"]);
  assert.equal(real!.layout, "data-panel");
  assert.equal(parseCards('[{"headline": "1.5% fee"}]')[0]!.headline, "1.5% fee");
});

test("a carousel that is too long keeps its last card", () => {
  const cards = parseCards(JSON.stringify(Array.from({ length: 14 }, (_, index) => ({ headline: `Card ${index + 1}` }))));
  assert.equal(cards.length, 10);
  assert.equal(cards.at(-1)!.headline, "Card 14");
});

test("one card is not a carousel", async () => {
  await assert.rejects(deriveCarousel(brief, acme(), { run: model({}, [{ headline: "Alone" }]).run }), /fewer than two/);
});

test("story frames become scenes", () => {
  const [first, second] = parseFrames(JSON.stringify([
    { layout: "text-center", text: "Bread in the fridge?\nIt goes stale faster", durationSec: 40 },
    { layout: "full-bleed", text: "Keep it | on the shelf", imageQuery: "bread shelf" },
  ]));
  assert.equal(first!.textOverlay, "Bread in the fridge? | It goes stale faster");
  assert.equal(first!.durationMs, 10_000);
  assert.deepEqual(second!.sources, [{ slot: "primary", type: "STOCK-IMAGE", assetDetails: "bread shelf" }]);
  // A bar in the text would otherwise split the line in the wrong place.
  assert.equal(second!.textOverlay, "Keep it / on the shelf");
});

test("the canned answers work for every format", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: undefined });
  for (const format of ["REEL", "CAROUSEL", "STORY"] as const) {
    const content = await derive(format, brief, acme(), { run: (input) => runPrompt(input) });
    assert.ok(("cards" in content ? content.cards : content.scenes).length >= 3, format);
  }
});
