// Every environment variable the service reads, in one place. Values are read when they are needed,
// not when the module loads, so tests and the command line can set them first.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Read a variable. An empty value counts as not set, so `KEY=` in a .env file is harmless. */
export function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function envNumber(name: string, fallback: number, min = -Infinity, max = Infinity): number {
  const raw = env(name);
  const value = raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function envFlag(name: string, fallback: boolean): boolean {
  const raw = env(name)?.toLowerCase();
  if (raw === undefined) return fallback;
  return !["0", "false", "no", "off"].includes(raw);
}

const resolveFromRoot = (value: string): string => path.resolve(PROJECT_ROOT, value);

/** `mock` answers from fixtures and calls nothing. It is the default, so a fresh clone costs nothing. */
export type ProviderMode = "mock" | "live";
export function providerMode(): ProviderMode {
  return env("AI_PROVIDER_MODE")?.toLowerCase() === "live" ? "live" : "mock";
}

export const config = {
  dbPath: () => {
    const value = env("FACTORY_DB_PATH");
    return value === ":memory:" ? value : resolveFromRoot(value ?? "data/factory.db");
  },
  /** Working files: narration, rendered video, cards. */
  outputRoot: () => resolveFromRoot(env("OUTPUT_ROOT") ?? "output"),
  /** The folder shared with the social poster. Finished pieces go to its PENDING directory. */
  contentRoot: () => resolveFromRoot(env("CONTENT_ROOT") ?? "content"),
  brandsDir: () => resolveFromRoot(env("BRANDS_DIR") ?? "config/brands"),
  defaultBrandId: () => env("DEFAULT_BRAND_ID") ?? "acme",
  redisUrl: () => env("REDIS_URL") ?? "redis://127.0.0.1:6379",
  controlPort: () => envNumber("FACTORY_CONTROL_PORT", 4700, 0, 65535),
  /** Only this machine by default. */
  controlHost: () => env("FACTORY_CONTROL_HOST") ?? "127.0.0.1",
  controlSecret: () => env("FACTORY_CONTROL_SECRET"),
  chromePath: () => env("CHROME_PATH"),
};

/** Read `.env` from the project folder, if there is one. Variables that are already set win. */
export function loadEnvFile(): void {
  const file = path.join(PROJECT_ROOT, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}
