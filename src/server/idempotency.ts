// Lets a caller repeat a request safely. When the dashboard gets no answer in time, it does not know
// whether the post was created; with the same Idempotency-Key it gets the first answer again.
//
// The answer is stored in the same transaction as the effect. So either both exist or neither, and
// there is no half-done state to clean up after a crash.
import { createHash } from "node:crypto";
import type { Db } from "../state/db.ts";
import { HttpError, type ApiRequest, type ApiResponse } from "./http.ts";

const KEEP_DAYS = 7;
const inProgress = new Set<string>();

/** JSON with sorted keys, so that the order of fields does not matter. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Runs `perform` once per key. `perform` does its slow work first and then calls `save` inside the
 * transaction that writes its result.
 */
export async function idempotent(
  db: Db,
  scope: string,
  request: ApiRequest,
  perform: (save: (response: ApiResponse) => void) => Promise<ApiResponse>,
): Promise<ApiResponse> {
  const key = request.idempotencyKey ?? (typeof request.body.requestId === "string" ? request.body.requestId : undefined);
  if (key === undefined) return perform(() => {});
  if (!/^[A-Za-z0-9._~-]{1,128}$/.test(key)) throw new HttpError(400, "the Idempotency-Key must have 1 to 128 letters, digits, or . _ ~ -");

  const hash = createHash("sha256").update(canonical(request.body)).digest("hex");
  const known = db.prepare("SELECT * FROM control_requests WHERE key = ?").get(key) as Record<string, unknown> | undefined;
  if (known) {
    if (known.scope !== scope || known.body_hash !== hash) throw new HttpError(409, "this Idempotency-Key was used for a different request");
    return { status: Number(known.status_code), body: JSON.parse(String(known.response_json)) as ApiResponse["body"] };
  }
  if (inProgress.has(key)) throw new HttpError(409, "a request with this Idempotency-Key is still running");

  inProgress.add(key);
  try {
    return await perform((response) => {
      db.prepare("DELETE FROM control_requests WHERE created_at < ?").run(new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString());
      db.prepare(
        "INSERT INTO control_requests (key, scope, body_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(key, scope, hash, response.status, JSON.stringify(response.body), new Date().toISOString());
    });
  } finally {
    inProgress.delete(key);
  }
}
