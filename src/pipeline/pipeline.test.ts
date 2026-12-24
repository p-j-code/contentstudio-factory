import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobHandler, stageOf } from "../queues/handler.ts";
import type { Stage } from "../queues/queues.ts";
import { recoverPieces } from "../queues/recovery.ts";
import { createPieceStore, type NewPiece } from "../state/pieces.ts";
import { fakeQueues, memoryDb } from "../testing.ts";
import { STEPS, type PieceStatus, type Step } from "../types.ts";
import { runPiece, type StepFunction } from "./pipeline.ts";

const STATUS: Record<Step, PieceStatus> = {
  brief: "briefed", derive: "derived", assets: "assets_ready", audio: "audio_ready", thumbnail: "thumb_ready",
  captions: "captioned", qa: "qa_pass", render: "rendered", post: "posted",
};

/** A pipeline whose steps only remember that they ran. */
function setup(over: Partial<NewPiece> = {}, replace: Partial<Record<Step, StepFunction>> = {}) {
  const pieces = createPieceStore(memoryDb());
  const ran: Step[] = [];
  const steps = Object.fromEntries(
    STEPS.map((step): [Step, StepFunction] => [
      step,
      async (context) => {
        ran.push(step);
        return replace[step]?.(context) ?? {
          status: STATUS[step],
          ...(step === "render" && context.piece.autonomy === "DRAFT" && { next: "done" as const }),
          ...(step === "post" && { update: { shippedZip: "a.zip" } }),
        };
      },
    ]),
  ) as Record<Step, StepFunction>;
  const id = pieces.create({ brandId: "acme", format: "REEL", topic: "Bread", ...over });
  return { pieces, ran, id, deps: { pieces, steps } };
}

test("an unattended piece runs through every step", async () => {
  const { id, deps, ran } = setup({ autonomy: "SILENT" });
  assert.equal((await runPiece(id, {}, deps)).status, "posted");
  assert.deepEqual(ran, STEPS);
});

test("a piece in review waits until a person approves it", async () => {
  const { id, deps, ran, pieces } = setup();
  assert.equal((await runPiece(id, {}, deps)).status, "qa_pass");
  await runPiece(id, {}, deps);
  assert.ok(!ran.includes("render"));
  assert.equal(pieces.approve(id), true);
  assert.equal((await runPiece(id, {}, deps)).status, "posted");
});

test("an approval does not carry over to a new version", async () => {
  const { id, deps, ran, pieces } = setup();
  await runPiece(id, {}, deps);
  pieces.approve(id);
  pieces.reset(id, "user_request");
  assert.equal((await runPiece(id, {}, deps)).status, "qa_pass");
  assert.ok(!ran.includes("render"));
});

test("a draft is rendered but never handed over", async () => {
  const { id, deps, ran } = setup({ autonomy: "DRAFT" });
  assert.equal((await runPiece(id, {}, deps)).currentStep, "done");
  assert.ok(!ran.includes("post"));
});

test("a piece that failed its check stays there, also when nobody is watching", async () => {
  const { id, deps, ran } = setup({ autonomy: "SILENT" }, { qa: async () => ({ status: "qa_fail", next: "qa" }) });
  assert.equal((await runPiece(id, {}, deps)).status, "qa_fail");
  assert.equal(ran.at(-1), "qa");
});

test("after an error only the rest is done", async () => {
  let broken = true;
  const { id, deps, ran } = setup({ autonomy: "SILENT" }, {
    audio: async () => {
      if (broken) throw new Error("no voice");
      return { status: "audio_ready" };
    },
  });
  await assert.rejects(runPiece(id, {}, deps), /no voice/);
  broken = false;
  await runPiece(id, {}, deps);
  assert.equal(ran.filter((step) => step === "derive").length, 1);
  assert.equal(ran.filter((step) => step === "audio").length, 2);
});

test("a piece that is cancelled during a step stops after it", async () => {
  const { pieces, id, deps, ran } = setup({ autonomy: "SILENT" }, {
    render: async () => {
      pieces.cancel(id);
      return { status: "rendered" };
    },
  });
  assert.equal((await runPiece(id, {}, deps)).status, "cancelled");
  assert.equal(ran.at(-1), "render");
});

test("each queue does its part and passes the piece on", async () => {
  const { id, deps, ran, pieces } = setup({ autonomy: "SILENT" });
  const { queues, added } = fakeQueues();
  const handle = createJobHandler(pieces, queues, deps);
  for (const [stage, last] of [["reasoning", "qa"], ["render", "render"], ["post", "post"]] as [Stage, Step][]) {
    await handle(stage, { job: { pieceId: id }, lastAttempt: false });
    assert.equal(ran.at(-1), last);
  }
  assert.deepEqual(added, [{ stage: "render", pieceId: id }, { stage: "post", pieceId: id }]);
});

test("an outdated job does not repeat work", async () => {
  const { id, deps, ran, pieces } = setup({ autonomy: "SILENT" });
  const { queues, added } = fakeQueues();
  await runPiece(id, { stopBefore: "post" }, deps);
  const before = ran.length;
  await createJobHandler(pieces, queues, deps)("reasoning", { job: { pieceId: id }, lastAttempt: true });
  assert.equal(ran.length, before);
  assert.deepEqual(added, [{ stage: "post", pieceId: id }]);
});

test("only the last attempt marks a piece as failed", async () => {
  const { id, deps, pieces } = setup({}, { derive: async () => { throw new Error("overloaded"); } });
  const handle = createJobHandler(pieces, fakeQueues().queues, deps);
  await assert.rejects(handle("reasoning", { job: { pieceId: id }, lastAttempt: false }));
  assert.equal(pieces.load(id)!.status, "briefed");
  await assert.rejects(handle("reasoning", { job: { pieceId: id }, lastAttempt: true }));
  assert.deepEqual([pieces.load(id)!.status, pieces.load(id)!.error], ["error", "reasoning: overloaded"]);
});

test("recovery queues what is unfinished and leaves alone what waits for a person", async () => {
  const { pieces, id, deps } = setup();
  await runPiece(id, {}, deps);
  const open = pieces.create({ brandId: "acme", format: "REEL", topic: "New" });
  const { queues, added } = fakeQueues();
  await recoverPieces(pieces, queues);
  assert.deepEqual(added, [{ stage: "reasoning", pieceId: open }]);
  // An approval survives, even if its job was lost.
  pieces.approve(id);
  assert.equal(stageOf(pieces.load(id)!), "render");
});

test("a failed piece is tried again after a pause, three times at most", async () => {
  const { pieces, id } = setup();
  const { queues } = fakeQueues();
  const minutes = (count: number) => Date.now() + count * 60_000;
  pieces.fail(id, "x");
  assert.equal((await recoverPieces(pieces, queues, minutes(4))).retried, 0);
  for (const pause of [6, 11, 21]) {
    assert.equal((await recoverPieces(pieces, queues, minutes(pause))).retried, 1, `${pause} minutes`);
    pieces.fail(id, "x");
  }
  assert.equal((await recoverPieces(pieces, queues, minutes(1000))).retried, 0);
});
