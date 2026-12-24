// One line per event: time, area, message, then the details as JSON.
import { env } from "./config.ts";

type Details = Record<string, unknown>;
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 50 } as const;
type Level = keyof typeof LEVELS;

function threshold(): number {
  const level = env("LOG_LEVEL")?.toLowerCase();
  return level && level in LEVELS ? LEVELS[level as Level] : LEVELS.info;
}

function write(level: Exclude<Level, "silent">, area: string, message: string, details?: Details): void {
  if (LEVELS[level] < threshold()) return;
  const extra = details && Object.keys(details).length > 0 ? ` ${JSON.stringify(details)}` : "";
  const line = `${new Date().toISOString()} ${level.padEnd(5)} [${area}] ${message}${extra}`;
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (area: string, message: string, details?: Details) => write("debug", area, message, details),
  info: (area: string, message: string, details?: Details) => write("info", area, message, details),
  warn: (area: string, message: string, details?: Details) => write("warn", area, message, details),
  error: (area: string, message: string, details?: Details) => write("error", area, message, details),
};

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
