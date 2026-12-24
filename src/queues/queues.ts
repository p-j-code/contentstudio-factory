// Three BullMQ queues, so that a slow render never blocks the writing of the next piece.
//
// A job is only a reminder that a piece has something to do. What that is, and what happened so far,
// is in SQLite. Jobs are therefore removed as soon as they end, and a lost Redis costs nothing: see
// recovery.ts.
import { Queue, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { config, envNumber } from "../config.ts";
import { errorText, log } from "../log.ts";

export const STAGES = ["reasoning", "render", "post"] as const;
export type Stage = (typeof STAGES)[number];

export interface PieceJob {
  pieceId: string;
}
export interface PieceQueues {
  add(stage: Stage, job: PieceJob): Promise<void>;
}

const PREFIX = "contentstudio-factory";
const RETRIES: Record<Stage, { attempts: number; delay: number }> = {
  reasoning: { attempts: 3, delay: 5_000 },
  render: { attempts: 2, delay: 10_000 },
  post: { attempts: 5, delay: 30_000 },
};
const concurrency = (stage: Stage): number =>
  ({
    reasoning: envNumber("REASONING_CONCURRENCY", 3, 1, 10),
    // Each render runs a browser of its own.
    render: envNumber("RENDER_CONCURRENCY", 1, 1, 3),
    post: 2,
  })[stage];

const connect = () => new Redis(config.redisUrl(), { maxRetriesPerRequest: null });
/** The first connection reports an outage for all of them. Without a listener, each would print its own. */
const reportedElsewhere = () => {};

/**
 * The client keeps commands until Redis is back, however long that takes. A caller of the API should
 * get an answer before that. If the command still runs later, it does no harm: job ids are fixed.
 */
function inTime<T>(command: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer from Redis at ${new URL(config.redisUrl()).host}`)), ms);
  });
  return Promise.race([command, limit]).finally(() => clearTimeout(timer));
}
const ANSWER_MS = 2000;

export function createQueues() {
  const connection = connect();
  let down = false;
  connection.on("error", (err) => {
    // The client tries again several times per second. Once per outage is enough for the log.
    if (!down) log.error("queue", "Redis is not reachable", { error: errorText(err) });
    down = true;
  });
  connection.on("ready", () => {
    if (down) log.info("queue", "Redis is back");
    down = false;
  });
  const queues = Object.fromEntries(
    STAGES.map((stage) => [stage, new Queue<PieceJob>(stage, { connection, prefix: PREFIX }).on("error", reportedElsewhere)]),
  ) as Record<Stage, Queue<PieceJob>>;

  return {
    /** Does nothing if the piece already has a job in this queue, because the job id is the same. */
    async add(stage: Stage, job: PieceJob): Promise<void> {
      const { attempts, delay } = RETRIES[stage];
      const added = queues[stage].add("run-piece", job, {
        jobId: `${stage}-${job.pieceId}`,
        attempts,
        backoff: { type: "exponential", delay },
        removeOnComplete: true,
        removeOnFail: true,
      });
      await inTime(added, ANSWER_MS);
    },
    async ping(ms = ANSWER_MS): Promise<void> {
      await inTime(connection.ping(), ms);
    },
    async close(): Promise<void> {
      await Promise.allSettled(Object.values(queues).map((queue) => queue.close()));
      connection.disconnect();
    },
  };
}

export interface JobInfo {
  job: PieceJob;
  /** True if BullMQ will not try this job again. */
  lastAttempt: boolean;
}

/** Starts one worker per queue. */
export function startWorkers(handle: (stage: Stage, info: JobInfo) => Promise<void>) {
  const connections: Redis[] = [];
  const workers = STAGES.map((stage) => {
    const connection = connect();
    connection.on("error", reportedElsewhere);
    connections.push(connection);
    const worker = new Worker<PieceJob>(
      stage,
      (job: Job<PieceJob>) =>
        handle(stage, { job: job.data, lastAttempt: job.attemptsMade + 1 >= (job.opts.attempts ?? 1) }),
      { connection, prefix: PREFIX, concurrency: concurrency(stage) },
    );
    worker.on("error", (err) => log.debug("queue", `${stage} worker`, { error: errorText(err) }));
    return worker;
  });
  return {
    /** Waits for the jobs that are running. */
    async close(): Promise<void> {
      await Promise.allSettled(workers.map((worker) => worker.close()));
      for (const connection of connections) connection.disconnect();
    },
  };
}
