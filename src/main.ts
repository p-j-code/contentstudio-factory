// The service: workers, the clock for series, and the control API.
import { config, loadEnvFile, providerMode } from "./config.ts";
import { errorText, log } from "./log.ts";
import { createJobHandler } from "./queues/handler.ts";
import { createQueues, startWorkers } from "./queues/queues.ts";
import { recoverPieces } from "./queues/recovery.ts";
import { runDueSeries } from "./series/runner.ts";
import { createControlServer } from "./server/server.ts";
import { getDb } from "./state/db.ts";
import { createPieceStore } from "./state/pieces.ts";

const STARTUP_TIMEOUT_MS = 10_000;
const TICK_MS = 60_000;

async function main(): Promise<void> {
  loadEnvFile();
  const db = getDb();
  const pieces = createPieceStore(db);
  const queues = createQueues();
  const server = createControlServer({ db, queues }, config.controlSecret() ?? "");

  let ticking: Promise<void> | undefined;
  /** Once a minute, and never twice at the same time. */
  const tick = (): Promise<void> => {
    ticking ??= (async () => {
      const { queued, retried } = await recoverPieces(pieces, queues);
      if (queued + retried > 0) log.debug("recovery", "checked", { queued, retried });
      await runDueSeries({ db, queues });
    })().finally(() => {
      ticking = undefined;
    });
    return ticking;
  };

  // Better to stop with a clear message than to run without workers.
  await queues.ping(STARTUP_TIMEOUT_MS);
  await tick();
  const workers = startWorkers(createJobHandler(pieces, queues));
  const timer = setInterval(() => {
    tick().catch((err: unknown) => log.error("main", "the check failed", { error: errorText(err) }));
  }, TICK_MS);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.controlPort(), config.controlHost(), resolve);
  });
  log.info("main", "ready", { mode: providerMode(), address: server.address() });

  let stopping = false;
  const stop = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log.info("main", "stopping, waiting for running steps");
    clearInterval(timer);
    server.close();
    await workers.close();
    await ticking?.catch(() => {});
    await queues.close();
    db.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop());
  process.on("SIGINT", () => void stop());
}

main().catch((err: unknown) => {
  log.error("main", `could not start: ${errorText(err)}`);
  process.exit(1);
});
