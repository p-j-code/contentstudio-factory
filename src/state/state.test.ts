import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryDb } from "../testing.ts";
import { createIdeaStore } from "./ideas.ts";
import { createPieceStore } from "./pieces.ts";
import { createSeriesStore, InvalidSeriesError, type NewSeries } from "./series.ts";

const setup = () => {
  const db = memoryDb();
  return { db, pieces: createPieceStore(db), series: createSeriesStore(db) };
};
const order = { brandId: "acme", format: "REEL" as const, topic: "Where to keep bread" };
const newSeries = (over: Partial<NewSeries> = {}): NewSeries => ({
  brandId: "acme",
  name: "Bread basics",
  pillar: "education",
  cadence: "daily",
  formatPlan: ["REEL"],
  ...over,
});

test("a new piece waits for review unless told otherwise", () => {
  const { pieces } = setup();
  const piece = pieces.load(pieces.create(order))!;
  assert.equal(piece.autonomy, "REVIEW");
  assert.equal(piece.currentStep, "brief");
  assert.equal(piece.contentId, piece.id);
  assert.match(piece.ctaToken, /^[a-f0-9]{32}$/);
});

test("a step stores its result together with the next step", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  assert.equal(pieces.advance(id, "assets", "derived", { content: { scenes: [] } }), true);
  const piece = pieces.load(id)!;
  assert.equal(piece.currentStep, "assets");
  assert.deepEqual(piece.content, { scenes: [] });
});

test("nothing can change a cancelled piece", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  assert.equal(pieces.cancel(id), true);
  assert.equal(pieces.advance(id, "derive", "briefed"), false);
  pieces.fail(id, "too late");
  assert.equal(pieces.load(id)!.status, "cancelled");
});

test("the database refuses to mark a piece as posted before the handoff", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  assert.throws(() => pieces.advance(id, "done", "posted"), /before it was handed over/);
  assert.equal(pieces.advance(id, "done", "posted", { shippedZip: "/tmp/a.zip" }), true);
});

test("a retry goes on at the step that failed and keeps earlier results", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  pieces.advance(id, "render", "qa_pass", { content: { scenes: [] } });
  pieces.fail(id, "Chrome crashed");
  assert.equal(pieces.failed()[0]!.id, id);
  assert.equal(pieces.retryFromError(id, true), true);
  const piece = pieces.load(id)!;
  assert.deepEqual([piece.status, piece.currentStep, piece.error], ["queued", "render", undefined]);
  assert.deepEqual(piece.content, { scenes: [] });
  assert.equal(pieces.retryFromError(id), false);
});

test("automatic retries are counted, a retry by hand starts the count again", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  const failAndCount = () => {
    pieces.fail(id, "x");
    return pieces.failed()[0]!.retries;
  };
  assert.equal(failAndCount(), 0);
  pieces.retryFromError(id, true);
  assert.equal(failAndCount(), 1);
  pieces.retryFromError(id, true);
  assert.equal(failAndCount(), 2);
  pieces.retryFromError(id);
  assert.equal(failAndCount(), 0);
});

test("a failed check writes the content again, a new version starts from the brief", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  pieces.advance(id, "qa", "qa_fail", { content: { scenes: [] }, qa: { pass: false, issues: ["x"], warnings: [] } });
  pieces.reset(id, "qa_fail");
  assert.equal(pieces.load(id)!.currentStep, "derive");
  assert.equal(pieces.load(id)!.content, undefined);
  pieces.reset(id, "user_request");
  assert.equal(pieces.load(id)!.currentStep, "brief");
});

test("pausing a series cancels only what would go out by itself", () => {
  const { pieces } = setup();
  const silent = pieces.create({ ...order, seriesId: "s", autonomy: "SILENT" });
  const review = pieces.create({ ...order, seriesId: "s" });
  const other = pieces.create({ ...order, autonomy: "SILENT" });
  assert.equal(pieces.cancelSeries("s"), 1);
  assert.deepEqual([silent, review, other].map((id) => pieces.load(id)!.status), ["cancelled", "queued", "queued"]);
});

test("token use is added up per step and model", () => {
  const { pieces } = setup();
  const id = pieces.create(order);
  const use = { step: "derive", provider: "groq", model: "m", inputTokens: 10, outputTokens: 5 };
  pieces.recordAiUse(id, use);
  pieces.recordAiUse(id, use);
  assert.deepEqual(pieces.load(id)!.aiUsage, [{ ...use, calls: 2, inputTokens: 20, outputTokens: 10 }]);
});

test("an idea batch is stored completely or not at all", () => {
  const { db } = setup();
  const ideas = createIdeaStore(db);
  const idea = { id: "1", brandId: "acme", batchId: "b", topic: "Proofing", format: "REEL" as const, hookScore: 50, createdAt: new Date().toISOString() };
  assert.throws(() => ideas.createBatch([idea, idea]));
  assert.deepEqual(ideas.recent("acme"), []);
  ideas.createBatch([idea]);
  assert.equal(ideas.recent("acme").length, 1);
  assert.equal(ideas.recent("other").length, 0);
});

test("invalid series are refused with a reason", () => {
  const { series } = setup();
  const cases: [Partial<NewSeries>, RegExp][] = [
    [{ name: " " }, /name/],
    [{ cadence: "hourly" }, /cadence/],
    [{ formatPlan: [] }, /formatPlan/],
    [{ formatPlan: ["PODCAST"] }, /formatPlan/],
    [{ topicSource: "list" }, /topicList/],
    [{ topicMode: "repeat" }, /repeat/],
    [{ postHourIST: 24 }, /postHourIST/],
    [{ generationLeadMinutes: -1 }, /generationLeadMinutes/],
  ];
  for (const [over, reason] of cases) {
    assert.throws(() => series.create(newSeries(over)), (err: Error) => err instanceof InvalidSeriesError && reason.test(err.message));
  }
});

test("topics that differ only in case or spaces are the same topic", () => {
  const { series } = setup();
  const id = series.create(newSeries({ topicSource: "list", topicList: ["Oven steam", " oven  STEAM ", "Proofing"] }));
  assert.deepEqual(series.load(id)!.topicList, ["Oven steam", "Proofing"]);
  series.recordRun(id, "Proofing");
  series.recordRun(id, "proofing");
  assert.deepEqual(series.load(id)!.usedTopics, ["Proofing"]);
  assert.equal(series.load(id)!.runCount, 2);
});
