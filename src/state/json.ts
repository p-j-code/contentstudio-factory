/** Read a JSON column. A missing or damaged value becomes the fallback instead of an exception. */
export function parseColumn<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
