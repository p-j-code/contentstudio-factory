// Remembers which provider keys failed and when to try them again. Stored in SQLite, so a restart
// does not forget that a key was rejected.
import type { Db } from "./db.ts";
import { getDb } from "./db.ts";

export interface HealthRecord {
  capability: string;
  keyId: string;
  provider: string;
  /** Milliseconds since 1970, or null when the provider is working. */
  retryAt: number | null;
  reason: string | null;
}

export interface HealthStore {
  read(capability: string, keyId: string): HealthRecord | null;
  write(record: HealthRecord): void;
}

export function createHealthStore(db: () => Db = getDb): HealthStore {
  return {
    read(capability, keyId) {
      const row = db()
        .prepare("SELECT * FROM provider_health WHERE capability = ? AND key_id = ?")
        .get(capability, keyId) as Record<string, unknown> | undefined;
      if (!row) return null;
      return {
        capability,
        keyId,
        provider: String(row.provider),
        retryAt: row.retry_at == null ? null : Number(row.retry_at),
        reason: row.reason == null ? null : String(row.reason),
      };
    },
    write(record) {
      db()
        .prepare(
          `INSERT INTO provider_health (capability, key_id, provider, retry_at, reason)
           VALUES (@capability, @keyId, @provider, @retryAt, @reason)
           ON CONFLICT (capability, key_id) DO UPDATE SET
             provider = excluded.provider, retry_at = excluded.retry_at, reason = excluded.reason`,
        )
        .run(record);
    },
  };
}
