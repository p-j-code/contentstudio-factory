import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunPrompt } from "../ai/text.ts";
import { createIdeaStore } from "../state/ideas.ts";
import { acme, memoryDb } from "../testing.ts";
import { createIdeas, parseIdeas } from "./board.ts";

const answer = `Sure!
===IDEA 1===
TOPIC: A tour of our oven
PILLAR: gossip
FORMAT: PODCAST
===IDEA 2===
ANGLE: no topic here
===IDEA 3===
TOPIC: Why do 3 of 10 loaves crack?
PILLAR: operations
ANGLE: steam
FORMAT: carousel`;

test("incomplete ideas are skipped and unknown formats become a reel", () => {
  assert.deepEqual(parseIdeas(answer).map((idea) => [idea.topic, idea.format]), [
    ["A tour of our oven", "REEL"],
    ["Why do 3 of 10 loaves crack?", "CAROUSEL"],
  ]);
});

test("ideas are stored, sorted by their opening, and not suggested again", async () => {
  const store = createIdeaStore(memoryDb());
  const prompts: string[] = [];
  const run: RunPrompt = async ({ prompt }) => {
    prompts.push(prompt);
    return { text: answer, provider: "test", model: "test", inputTokens: 0, outputTokens: 0 };
  };
  const ideas = await createIdeas({ query: "ovens", count: 5 }, acme(), store, { run });
  assert.equal(ideas[0]!.topic, "Why do 3 of 10 loaves crack?");
  assert.equal(ideas[1]!.pillar, "education", "a pillar that the brand does not have is replaced");
  assert.equal(store.recent("acme").length, 2);
  await createIdeas({ query: "ovens" }, acme(), store, { run });
  assert.doesNotMatch(prompts[0]!, /Do not repeat/);
  assert.match(prompts[1]!, /Do not repeat these:\n[\s\S]*A tour of our oven/);
});
