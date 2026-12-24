// Models are asked for plain JSON and sometimes add a sentence or a code fence around it.

/** The outermost JSON array or object in a model's answer, or null if there is none. */
export function extractJson(answer: string, kind: "array" | "object"): unknown {
  const [open, close] = kind === "array" ? ["[", "]"] : ["{", "}"];
  const first = answer.indexOf(open);
  const last = answer.lastIndexOf(close);
  if (first < 0 || last <= first) return null;
  try {
    return JSON.parse(answer.slice(first, last + 1));
  } catch {
    return null;
  }
}

export const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
export const asNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
export const asRecords = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
    : [];
