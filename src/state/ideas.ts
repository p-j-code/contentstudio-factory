import type { Format, IdeaCandidate } from "../types.ts";
import type { Db } from "./db.ts";

type Row = Record<string, unknown>;
const toIdea = (row: Row): IdeaCandidate => ({
  id: String(row.id),
  brandId: String(row.brand_id),
  batchId: String(row.batch_id),
  topic: String(row.topic),
  pillar: row.pillar == null ? undefined : String(row.pillar),
  angle: row.angle == null ? undefined : String(row.angle),
  format: row.format as Format,
  hookScore: Number(row.hook_score),
  createdAt: String(row.created_at),
});

const DAY_MS = 86_400_000;

export type IdeaStore = ReturnType<typeof createIdeaStore>;

export function createIdeaStore(db: Db) {
  return {
    /** All or nothing, so a crash cannot leave half a batch behind. */
    createBatch(ideas: IdeaCandidate[]): void {
      const insert = db.prepare(
        `INSERT INTO ideas (id, brand_id, batch_id, topic, pillar, angle, format, hook_score, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      db.transaction(() => {
        for (const idea of ideas) {
          insert.run(
            idea.id,
            idea.brandId,
            idea.batchId,
            idea.topic,
            idea.pillar ?? null,
            idea.angle ?? null,
            idea.format,
            idea.hookScore,
            idea.createdAt,
          );
        }
      })();
    },

    load(id: string): IdeaCandidate | null {
      const row = db.prepare("SELECT * FROM ideas WHERE id = ?").get(id) as Row | undefined;
      return row ? toIdea(row) : null;
    },

    /** Topics suggested lately for this brand, so that the next board does not repeat them. */
    recent(brandId: string, days = 30): IdeaCandidate[] {
      const since = new Date(Date.now() - days * DAY_MS).toISOString();
      const rows = db
        .prepare("SELECT * FROM ideas WHERE brand_id = ? AND created_at > ? ORDER BY created_at DESC")
        .all(brandId, since) as Row[];
      return rows.map(toIdea);
    },
  };
}
