import { errorText, log } from "../log.ts";
import { isHeld, runPiece, type PipelineDeps, type RunOptions } from "../pipeline/pipeline.ts";
import type { PieceStore } from "../state/pieces.ts";
import type { Piece } from "../types.ts";
import type { JobInfo, PieceQueues, Stage } from "./queues.ts";

/** The queue that a piece belongs in now, or null when it is finished, failed or waits for a person. */
export function stageOf(piece: Piece): Stage | null {
  if (piece.currentStep === "done" || ["posted", "cancelled", "error"].includes(piece.status) || isHeld(piece)) return null;
  return piece.currentStep === "render" || piece.currentStep === "post" ? piece.currentStep : "reasoning";
}

const STOP_BEFORE: Record<Stage, RunOptions["stopBefore"]> = { reasoning: "render", render: "post", post: undefined };

/** What a worker does with a job: run the steps of its stage and pass the piece on. */
export function createJobHandler(pieces: PieceStore, queues: PieceQueues, deps: PipelineDeps = {}) {
  return async (stage: Stage, { job, lastAttempt }: JobInfo): Promise<void> => {
    try {
      let piece = pieces.load(job.pieceId);
      if (!piece) return;
      // An old job may find that the piece has moved on. Then its own stage has nothing to do.
      if (stageOf(piece) === stage) {
        piece = await runPiece(piece.id, { stopBefore: STOP_BEFORE[stage] }, { ...deps, pieces });
      }
      const next = stageOf(piece);
      if (next && next !== stage) await queues.add(next, { pieceId: piece.id });
    } catch (err) {
      log.warn("queue", `${stage} failed`, { piece: job.pieceId, final: lastAttempt, error: errorText(err) });
      // Until the last attempt the piece keeps its status, so that the next one can go on.
      if (lastAttempt) pieces.fail(job.pieceId, `${stage}: ${errorText(err)}`);
      throw err;
    }
  };
}
