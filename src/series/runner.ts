// Makes the next piece of a series: chooses format and topic, creates the piece and sets the time of
// the next run.
import type { RunPrompt } from "../ai/text.ts";
import { getBrand, publishTargetFor } from "../brand/brands.ts";
import { createIdeas } from "../ideation/board.ts";
import { errorText, log } from "../log.ts";
import type { PieceQueues } from "../queues/queues.ts";
import type { Db } from "../state/db.ts";
import { createIdeaStore } from "../state/ideas.ts";
import { createPieceStore } from "../state/pieces.ts";
import { createSeriesStore, topicKey } from "../state/series.ts";
import type { Series } from "../types.ts";
import { nextSlot, type Slot } from "./schedule.ts";

export interface SeriesDeps {
  db: Db;
  queues: PieceQueues;
  run?: RunPrompt;
  now?: () => Date;
}

export class SeriesBusyError extends Error {
  override name = "SeriesBusyError";
}

/** After this the post would come too late, for example because the service was not running. */
const MAX_DELAY_MS = 15 * 60_000;

/** The next topic, or null when a list is used up. */
async function pickTopic(series: Series, { db, run }: SeriesDeps): Promise<{ topic: string; angle?: string } | null> {
  const used = new Set(series.usedTopics.map(topicKey));
  if (series.topicSource === "list") {
    const topic = series.topicMode === "repeat"
      ? series.topicList[series.runCount % series.topicList.length]
      : series.topicList.find((candidate) => !used.has(topicKey(candidate)));
    return topic ? { topic } : null;
  }
  const ideas = await createIdeas(
    { query: series.name, pillar: series.pillar, count: 5 },
    getBrand(series.brandId),
    createIdeaStore(db),
    { run },
  );
  const fresh = ideas.find((idea) => !used.has(topicKey(idea.topic)));
  if (!fresh) throw new Error("the model only suggested topics that this series already had");
  return fresh;
}

const running = new Set<string>();

/**
 * One run. `commit` is called inside the transaction that creates the piece, so that a caller can
 * store its own record together with it.
 */
export async function runSeries(
  id: string,
  slot: Slot,
  deps: SeriesDeps,
  commit: (pieceId: string | null) => void = () => {},
): Promise<string | null> {
  const store = createSeriesStore(deps.db);
  if (running.has(id)) throw new SeriesBusyError("this series is already making a piece");
  running.add(id);
  try {
    const series = store.load(id);
    if (!series) throw new Error("the series does not exist");
    const brand = getBrand(series.brandId);
    const format = series.formatPlan[series.runCount % series.formatPlan.length]!;
    const chosen = await pickTopic(series, deps);

    const pieceId = deps.db.transaction(() => {
      // Choosing a topic takes a while. Someone may have paused or deleted the series since.
      const current = store.load(id);
      if (!current || current.paused || !chosen) {
        if (current && !chosen) {
          log.info("series", "paused, because its list of topics is used up", { series: series.name });
          store.setPaused(id, true);
        }
        commit(null);
        return null;
      }
      const created = createPieceStore(deps.db).create({
        brandId: brand.id,
        format,
        topic: chosen.topic,
        brief: { pillar: series.pillar, angle: chosen.angle },
        autonomy: series.autonomy,
        seriesId: id,
        postAt: slot.postAt.toISOString(),
        publish: publishTargetFor(brand, format),
      });
      store.recordRun(id, chosen.topic);
      store.setNextRunAt(id, nextSlot(series, slot.generateAt).generateAt.toISOString());
      commit(created);
      return created;
    })();
    // If this fails, recovery adds the job within a minute.
    if (pieceId) {
      await deps.queues.add("reasoning", { pieceId }).catch((err: unknown) =>
        log.warn("series", "could not queue the piece yet", { piece: pieceId, error: errorText(err) }),
      );
    }
    return pieceId;
  } finally {
    running.delete(id);
  }
}

/** Run every series whose time has come. Called once a minute. */
export async function runDueSeries(deps: SeriesDeps): Promise<void> {
  const store = createSeriesStore(deps.db);
  const now = (deps.now ?? (() => new Date()))();
  for (const series of store.list()) {
    if (series.paused) continue;
    const generateAt = new Date(series.nextRunAt ?? NaN);
    if (Number.isNaN(generateAt.getTime())) {
      store.setNextRunAt(series.id, nextSlot(series, now).generateAt.toISOString());
      continue;
    }
    if (generateAt > now) continue;
    const postAt = new Date(generateAt.getTime() + series.generationLeadMinutes * 60_000);
    if (now.getTime() - postAt.getTime() > MAX_DELAY_MS) {
      const next = nextSlot(series, now);
      store.setNextRunAt(series.id, next.generateAt.toISOString());
      log.warn("series", "missed a post, nothing was made", { series: series.name, missed: postAt.toISOString(), next: next.postAt.toISOString() });
      continue;
    }
    try {
      await runSeries(series.id, { generateAt, postAt }, deps);
    } catch (err) {
      // The time stays as it is, so this is tried again every minute until it is too late.
      log.warn("series", "run failed", { series: series.name, error: errorText(err) });
    }
  }
}
