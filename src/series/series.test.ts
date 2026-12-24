import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunPrompt } from "../ai/text.ts";
import { createPieceStore } from "../state/pieces.ts";
import { createSeriesStore, type NewSeries } from "../state/series.ts";
import { fakeQueues, memoryDb } from "../testing.ts";
import { runDueSeries, runSeries, SeriesBusyError } from "./runner.ts";
import { nextSlot, plannedSlot } from "./schedule.ts";

const timing = (over: object = {}) => ({ cadence: "daily" as const, postHourIST: 9, generationLeadMinutes: 60, ...over });
const slotAt = (over: object, from: string) => {
  const { generateAt, postAt } = nextSlot(timing(over), new Date(from));
  return [generateAt.toISOString(), postAt.toISOString()];
};

test("nine o'clock in India is half past three in UTC, and the work starts earlier", () => {
  assert.deepEqual(slotAt({}, "2026-01-15T00:00:00Z"), ["2026-01-15T02:30:00.000Z", "2026-01-15T03:30:00.000Z"]);
  // The work for today should have started already.
  assert.deepEqual(slotAt({}, "2026-01-15T02:30:00Z")[1], "2026-01-16T03:30:00.000Z");
});

test("weekdays and weeks are counted in India, not in UTC", () => {
  // Friday 23:00 UTC is already Saturday in India.
  assert.equal(slotAt({ cadence: "weekdays" }, "2026-01-16T23:00:00Z")[1], "2026-01-19T03:30:00.000Z");
  // Two o'clock on Monday morning in India is still Sunday in UTC.
  assert.equal(slotAt({ cadence: "weekly", postHourIST: 2 }, "2026-01-15T00:00:00Z")[1], "2026-01-18T20:30:00.000Z");
});

test("a run by hand takes the slot that is planned next", () => {
  const now = new Date("2026-01-15T00:00:00Z");
  assert.equal(plannedSlot({ ...timing(), nextRunAt: "2026-01-17T02:30:00.000Z" }, now).postAt.toISOString(), "2026-01-17T03:30:00.000Z");
  assert.equal(plannedSlot({ ...timing(), nextRunAt: "2026-01-10T02:30:00.000Z" }, now).postAt.toISOString(), "2026-01-15T03:30:00.000Z");
});

function setup(over: Partial<NewSeries> = {}, run?: RunPrompt) {
  const db = memoryDb();
  const series = createSeriesStore(db);
  const pieces = createPieceStore(db);
  const { queues, added } = fakeQueues();
  const id = series.create({
    brandId: "acme", name: "Bread basics", pillar: "education", cadence: "daily", formatPlan: ["REEL", "CAROUSEL"],
    topicSource: "list", topicList: ["Oven steam", "Proofing"], postHourIST: 9, generationLeadMinutes: 60, ...over,
  });
  return { db, series, pieces, id, added, deps: { db, queues, run } };
}
const slot = nextSlot(timing(), new Date("2026-01-15T00:00:00Z"));
const ideas = (...topics: string[]): RunPrompt => async () => ({
  text: topics.map((topic, index) => `===IDEA ${index + 1}===\nTOPIC: ${topic}`).join("\n"),
  provider: "test", model: "test", inputTokens: 0, outputTokens: 0,
});

test("a run makes one piece with the next topic and format", async () => {
  const { id, deps, pieces, series, added } = setup();
  const first = pieces.load((await runSeries(id, slot, deps))!)!;
  const second = pieces.load((await runSeries(id, slot, deps))!)!;
  assert.deepEqual([first.topic, first.format, first.postAt], ["Oven steam", "REEL", "2026-01-15T03:30:00.000Z"]);
  assert.deepEqual([second.topic, second.format], ["Proofing", "CAROUSEL"]);
  assert.equal(series.load(id)!.nextRunAt, "2026-01-16T02:30:00.000Z");
  assert.deepEqual(added.map((job) => job.stage), ["reasoning", "reasoning"]);
});

test("a series pauses when its list is used up, or starts again if it should", async () => {
  const once = setup({ topicList: ["Oven steam"] });
  await runSeries(once.id, slot, once.deps);
  assert.equal(await runSeries(once.id, slot, once.deps), null);
  assert.equal(once.series.load(once.id)!.paused, true);

  const again = setup({ topicList: ["Oven steam"], topicMode: "repeat" });
  await runSeries(again.id, slot, again.deps);
  assert.ok(await runSeries(again.id, slot, again.deps));
});

test("suggested topics are never repeated", async () => {
  const { id, deps, pieces } = setup({ topicSource: "pillar-auto", topicList: undefined }, ideas("Oven steam", "Proofing"));
  const topics = [await runSeries(id, slot, deps), await runSeries(id, slot, deps)].map((piece) => pieces.load(piece!)!.topic);
  assert.deepEqual(topics.sort(), ["Oven steam", "Proofing"]);
  await assert.rejects(runSeries(id, slot, deps), /already had/);
});

test("a series that is paused while the model thinks makes nothing", async () => {
  const context = setup({ topicSource: "pillar-auto", topicList: undefined }, async (input) => {
    context.series.setPaused(context.id, true);
    return ideas("Oven steam")(input);
  });
  assert.equal(await runSeries(context.id, slot, context.deps), null);
  assert.deepEqual(context.pieces.recent(), []);
});

test("two runs of one series at the same time are refused", async () => {
  const { id, deps } = setup({ topicSource: "pillar-auto", topicList: undefined }, ideas("Oven steam"));
  const first = runSeries(id, slot, deps);
  await assert.rejects(runSeries(id, slot, deps), SeriesBusyError);
  assert.ok(await first);
});

test("the clock runs what is due and skips what is too late", async () => {
  const { id, deps, series, pieces } = setup();
  const at = (time: string) => runDueSeries({ ...deps, now: () => new Date(time) });
  await at("2026-01-15T00:00:00Z");
  assert.equal(series.load(id)!.nextRunAt, "2026-01-15T02:30:00.000Z");
  await at("2026-01-15T02:29:00Z");
  assert.equal(pieces.recent().length, 0);
  // A late start is fine as long as the post can still go out on time.
  await at("2026-01-15T03:00:00Z");
  assert.equal(pieces.recent()[0]!.postAt, "2026-01-15T03:30:00.000Z");
  // The service was off for two days. Old posts are not made up for.
  await at("2026-01-18T12:00:00Z");
  assert.equal(pieces.recent().length, 1);
  assert.equal(series.load(id)!.nextRunAt, "2026-01-19T02:30:00.000Z");
});
