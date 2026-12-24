// Makes Redis match SQLite again. This runs at the start, before the workers, and then every minute.
// It covers a crash between two steps, a Redis that lost its data, and a job that could not be added.
import { envNumber } from "../config.ts";
import { errorText, log } from "../log.ts";
import type { PieceStore } from "../state/pieces.ts";
import { stageOf } from "./handler.ts";
import type { PieceQueues } from "./queues.ts";

/** Later attempts wait longer: 5, 10 and 20 minutes by default. */
const retryDelayMs = (retries: number) => envNumber("FACTORY_AUTO_RETRY_BASE_MS", 5 * 60_000, 1000) * 2 ** retries;

export async function recoverPieces(pieces: PieceStore, queues: PieceQueues, now = Date.now()): Promise<{ queued: number; retried: number }> {
  const maxRetries = envNumber("FACTORY_AUTO_RETRY_MAX", 3, 0, 10);
  let retried = 0;
  for (const { id, retries, failedAt } of pieces.failed()) {
    if (retries < maxRetries && now >= failedAt + retryDelayMs(retries) && pieces.retryFromError(id, true)) {
      log.info("recovery", "trying a failed piece again", { piece: id, retry: retries + 1, of: maxRetries });
      retried++;
    }
  }
  let queued = 0;
  for (const piece of pieces.unfinished()) {
    const stage = stageOf(piece);
    if (!stage) continue;
    try {
      // Harmless if the job is still there.
      await queues.add(stage, { pieceId: piece.id });
      queued++;
    } catch (err) {
      // The others would fail as well. The next check tries again.
      log.warn("recovery", "could not queue the unfinished pieces", { error: errorText(err) });
      break;
    }
  }
  return { queued, retried };
}
