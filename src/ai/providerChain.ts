// Try providers in order until one answers, and remember which ones are not worth asking.
//
// Three kinds of failure need three different waits:
//   - a rejected key will not fix itself, so it is left alone for a day;
//   - "too many requests" means "not right now", so the provider's own waiting time is used;
//   - anything else (timeouts, 5xx) gets a pause of ten minutes.
// A search without a result is no failure: the next provider is asked, and nobody gets a pause.
// Treating a rate limit like a broken key would switch off a working provider for hours.
import { env, envNumber } from "../config.ts";
import { log } from "../log.ts";
import { createHealthStore, type HealthStore } from "../state/providerHealth.ts";

const MINUTE = 60_000;
const failureCooldownMs = () => envNumber("PROVIDER_COOLDOWN_MS", 10 * MINUTE, 0);
const INVALID_KEY_COOLDOWN_MS = 24 * 60 * MINUTE;
const RATE_LIMIT_MIN_MS = 20_000;
const RATE_LIMIT_MAX_MS = 5 * MINUTE;
/** The longest that one call may wait for rate limits to pass. */
const MAX_TOTAL_WAIT_MS = 90_000;
const MAX_ROUNDS = 3;

export interface ChainEntry<T> {
  capability: "text" | "stock-image" | "stock-video" | "ai-image";
  provider: string;
  /** Identifies the key without revealing it, see `keyId`. */
  keyId: string;
  run: () => Promise<T>;
}

export class RateLimitedError extends Error {
  override name = "RateLimitedError";
  readonly retryAfterMs: number;
  constructor(message: string, retryAfterMs = RATE_LIMIT_MIN_MS) {
    super(message);
    this.retryAfterMs = Math.min(RATE_LIMIT_MAX_MS, Math.max(RATE_LIMIT_MIN_MS, retryAfterMs));
  }
}

export class InvalidKeyError extends Error {
  override name = "InvalidKeyError";
}

/** The provider works, it just has nothing for this request. */
export class NoResultError extends Error {
  override name = "NoResultError";
}

/** A name for a key that is safe to store and to log. */
export function keyId(provider: string, key: string): string {
  return `${provider}:…${key.slice(-4)}`;
}

/** Waiting time from `Retry-After` (seconds) or from a header such as `x-ratelimit-reset-tokens: 1m20s`. */
export function retryAfterMs(headers: { get(name: string): string | null }): number | undefined {
  const seconds = Number(headers.get("retry-after"));
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  for (const name of ["x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"]) {
    const match = /^(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(headers.get(name)?.trim() ?? "");
    const ms = (Number(match?.[1] ?? 0) * 60 + Number(match?.[2] ?? 0)) * 1000;
    if (ms > 0) return ms;
  }
  return undefined;
}

/** Turn an HTTP error into the kind of failure that the chain understands. */
export async function assertOk(res: Response, provider: string): Promise<void> {
  if (res.ok) return;
  const body = (await res.text().catch(() => "")).slice(0, 300);
  const message = `${provider} answered ${res.status}: ${body}`;
  if (res.status === 429 || res.status === 529) throw new RateLimitedError(message, retryAfterMs(res.headers));
  // Google and Pixabay answer 400 for a bad key.
  const keyComplaint = /api[_ -]?key/i.test(body) && /invalid|not valid|missing/i.test(body);
  if (res.status === 401 || res.status === 403 || (res.status === 400 && keyComplaint)) {
    throw new InvalidKeyError(message);
  }
  throw new Error(message);
}

export interface ChainDeps {
  health?: HealthStore;
  sleep?: (ms: number) => Promise<void>;
}

/** The first answer, or null when every provider failed. The caller decides what to do then. */
export async function firstWorking<T>(
  entries: ChainEntry<T>[],
  deps: ChainDeps = {},
): Promise<{ value: T; provider: string } | null> {
  const health = deps.health ?? createHealthStore();
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const deadline = Date.now() + MAX_TOTAL_WAIT_MS;
  // Providers that were waited for are asked again even if the clock has not quite reached their time.
  const waitedFor = new Set<string>();

  for (let round = 1; ; round++) {
    for (const entry of entries) {
      const known = health.read(entry.capability, entry.keyId);
      if (known?.retryAt && known.retryAt > Date.now() && !waitedFor.has(entry.keyId)) continue;
      waitedFor.delete(entry.keyId);

      const remember = (retryAt: number | null, reason: string | null) =>
        health.write({ capability: entry.capability, keyId: entry.keyId, provider: entry.provider, retryAt, reason });
      try {
        const value = await entry.run();
        remember(null, null);
        return { value, provider: entry.provider };
      } catch (err) {
        if (err instanceof NoResultError) {
          remember(null, null);
        } else if (err instanceof RateLimitedError) {
          remember(Date.now() + err.retryAfterMs, "rate-limited");
        } else if (err instanceof InvalidKeyError) {
          remember(Date.now() + INVALID_KEY_COOLDOWN_MS, "invalid-key");
          log.warn("ai", `${entry.provider} rejected its API key. Fix the key: until then the chain is one provider shorter`);
        } else {
          remember(Date.now() + failureCooldownMs(), "failed");
          log.warn("ai", `${entry.provider} failed`, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    }

    // Waiting only helps against rate limits. Any other failure would just happen again.
    const limited = entries
      .map((entry) => health.read(entry.capability, entry.keyId))
      .filter((record) => record?.reason === "rate-limited" && record.retryAt !== null);
    const soonest = Math.min(...limited.map((record) => record!.retryAt!));
    if (round >= MAX_ROUNDS || limited.length === 0 || soonest > deadline) return null;
    for (const record of limited) if (record!.retryAt! <= soonest) waitedFor.add(record!.keyId);
    log.info("ai", "every provider is busy, waiting", { ms: Math.max(0, soonest - Date.now()) });
    await sleep(Math.max(0, soonest - Date.now()));
  }
}

/** Build an entry only if its key is configured. */
export function entryFor<T>(
  capability: ChainEntry<T>["capability"],
  provider: string,
  keyName: string,
  run: (key: string) => Promise<T>,
): ChainEntry<T>[] {
  const key = env(keyName);
  return key ? [{ capability, provider, keyId: keyId(provider, key), run: () => run(key) }] : [];
}
