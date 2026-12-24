// Canned answers for mock mode. They are always the same short lesson about storing bread, whatever
// the topic is: they show how a piece is built, not what a model would write.
import type { PromptInput } from "./text.ts";

const REEL_PLAN = {
  totalDurationSec: 26,
  scenes: [
    { beat: "hook", intent: "challenge a common habit", approxDurationMs: 3500 },
    { beat: "why", intent: "say what goes wrong", approxDurationMs: 5500 },
    { beat: "compare", intent: "fridge against room temperature", approxDurationMs: 5500 },
    { beat: "re-hook", intent: "the steps, with the one most people skip", approxDurationMs: 6500 },
    { beat: "cta", intent: "close the loop with one ask", approxDurationMs: 5000 },
  ],
};

const REEL_SCENES = [
  {
    durationMs: 3500,
    composition: "SOLO",
    sources: [{ slot: "primary", type: "CARD", assetDetails: "card:hook-stamp" }],
    textOverlay: "STOP! | Your fridge is ageing your bread",
    transition: "cut",
    audioSync: "Stop putting your bread in the fridge. It goes stale faster there.",
  },
  {
    durationMs: 5500,
    composition: "SOLO",
    sources: [{ slot: "primary", type: "STOCK-IMAGE", assetDetails: "sliced sourdough loaf on a wooden board" }],
    textOverlay: "Cold makes the crumb firm",
    transition: "whip",
    audioSync: "In the cold, the starch in the crumb turns firm, so yesterday's loaf feels old.",
  },
  {
    durationMs: 5500,
    composition: "SOLO",
    sources: [{ slot: "primary", type: "CARD", assetDetails: "card:comparison" }],
    textOverlay: "In the fridge: firm and dry | On the shelf: soft all day",
    transition: "slide",
    audioSync: "On the shelf, in a paper bag, the same loaf stays soft through the day.",
  },
  {
    durationMs: 6500,
    composition: "SOLO",
    sources: [{ slot: "primary", type: "CARD", assetDetails: "card:checklist" }],
    textOverlay: "Cool the loaf fully ; Bag it at room temperature ; Freeze what stays unsold",
    transition: "punch",
    audioSync: "But one step gets skipped... let it cool fully, then bag it, and freeze the rest.",
  },
  {
    durationMs: 5000,
    composition: "SOLO",
    sources: [{ slot: "primary", type: "CARD", assetDetails: "card:offer" }],
    textOverlay: "Bake what you will sell ; Run your bakery on Acme",
    transition: "zoom",
    audioSync: "Better still, bake only what you will sell. Run your bakery on Acme.",
  },
];

const CAROUSEL_PLAN = {
  slots: [
    { role: "hook", intent: "challenge a common habit" },
    { role: "insight", intent: "why cold bread goes stale" },
    { role: "insight", intent: "what to do instead" },
    { role: "insight", intent: "compare the three places to keep bread" },
    { role: "cta", intent: "one ask" },
  ],
};

const CAROUSEL_CARDS = [
  { layout: "centered", headline: "Your fridge is ageing your bread", body: "Where to keep a loaf instead", altText: "Title card about storing bread" },
  { layout: "image-top", headline: "Cold makes the crumb firm", body: "In the fridge the starch sets quickly, so the loaf feels a day older than it is.", imageQuery: "sliced sourdough loaf on a wooden board", altText: "A sliced loaf on a board" },
  { layout: "list-numbered", headline: "Three steps after baking", body: "Cool the loaf fully\nBag it at room temperature\nFreeze what stays unsold", altText: "List of three storage steps" },
  { layout: "before-after", headline: "Same loaf, two shelves", body: "In the fridge: firm and dry by evening\nOn the shelf: soft through the day", altText: "Comparison of fridge and shelf storage" },
  { layout: "centered", headline: "Save this for your next bake", body: "Run your bakery on Acme", altText: "Closing card" },
];

const STORY_PLAN = {
  arc: [
    { type: "hook", intent: "ask a question" },
    { type: "content", intent: "give the reason" },
    { type: "cta", intent: "one ask" },
  ],
};

const STORY_SCENES = [
  { layout: "text-center", text: "Bread in the fridge?\nIt goes stale faster there", audioSync: "Do you keep your bread in the fridge? It goes stale faster there.", durationSec: 4 },
  { layout: "full-bleed", text: "Keep it on the shelf\nCool it first, then use a paper bag", audioSync: "Let the loaf cool, put it in a paper bag, and leave it on the shelf.", durationSec: 5, imageQuery: "fresh bread in a paper bag" },
  { layout: "text-center", text: "Run your bakery on Acme", audioSync: "Want to bake only what you will sell? Run your bakery on Acme.", durationSec: 4 },
];

const CAPTIONS = `===INSTAGRAM===
Your fridge is ageing your bread.

Let the loaf cool, bag it at room temperature, and freeze what you will not sell today.

Where do you keep yours?
HASHTAGS: #bakerytips #bakerybusiness #punebakers #bread
===FACEBOOK===
Keeping bread in the fridge makes it go stale faster. Cool it, bag it, and leave it on the shelf. What works in your bakery?
===LINKEDIN===
A small habit that costs bakeries good bread: storing loaves in the fridge.

Cold sets the starch in the crumb, so the loaf feels old sooner. Cool it fully, bag it at room temperature, and freeze what stays unsold.
===YOUTUBE_TITLE===
Stop putting bread in the fridge
===YOUTUBE_DESCRIPTION===
Why bread goes stale faster in the fridge, and three simple steps to keep a loaf soft through the day.
===TELEGRAM===
Bread goes stale faster in the fridge. Cool it, bag it, keep it on the shelf.`;

const IDEAS = `===IDEA 1===
TOPIC: Why does bread go stale faster in the fridge?
PILLAR: education
ANGLE: the shelf beats the fridge
FORMAT: REEL
===IDEA 2===
TOPIC: 3 signs that your dough needs more time
PILLAR: education
ANGLE: what to look for before the oven
FORMAT: CAROUSEL
===IDEA 3===
TOPIC: Stop guessing how many loaves to bake tomorrow
PILLAR: operations
ANGLE: plan from what was left over
FORMAT: REEL
===IDEA 4===
TOPIC: How to take cake orders without losing one
PILLAR: operations
ANGLE: one list for the whole team
FORMAT: STORY
===IDEA 5===
TOPIC: The mistake that makes a packed counter look empty
PILLAR: operations
ANGLE: how to refill through the day
FORMAT: CAROUSEL`;

const json = (value: unknown) => JSON.stringify(value);

export function mockAnswer({ task }: Pick<PromptInput, "task">): string {
  switch (task) {
    case "reel-plan":
      return json(REEL_PLAN);
    case "reel-scenes":
      return json(REEL_SCENES);
    case "carousel-plan":
      return json(CAROUSEL_PLAN);
    case "carousel-cards":
      return json(CAROUSEL_CARDS);
    case "story-plan":
      return json(STORY_PLAN);
    case "story-scenes":
      return json(STORY_SCENES);
    case "captions":
      return CAPTIONS;
    case "ideas":
      return IDEAS;
  }
}
