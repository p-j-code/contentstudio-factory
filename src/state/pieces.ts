// The piece store. A piece moves through the pipeline by `advance`, which writes a step's result and
// the move to the next step in one statement. A crash therefore leaves the piece either before the
// step or after it, and a restart carries on from there.
import { randomUUID } from "node:crypto";
import type {
  AiUsage,
  AssetRef,
  AudioMix,
  Autonomy,
  Brief,
  Captions,
  Content,
  Format,
  OutputFile,
  Piece,
  PieceStatus,
  PublishTarget,
  QaResult,
  Step,
  VoiceTrack,
} from "../types.ts";
import type { Db } from "./db.ts";
import { parseColumn } from "./json.ts";

export interface NewPiece {
  brandId: string;
  format: Format;
  topic: string;
  autonomy?: Autonomy;
  brief?: Partial<Brief>;
  seriesId?: string;
  ideaId?: string;
  postAt?: string;
  publish?: PublishTarget;
}

/** What a step may write. `contentId` and `ctaToken` are missing on purpose: they never change. */
export interface PieceUpdate {
  brief?: Brief;
  content?: Content;
  assets?: AssetRef[];
  audio?: { voice?: VoiceTrack; mix?: AudioMix };
  thumbnail?: string;
  captions?: Captions;
  qa?: QaResult;
  outputs?: OutputFile[];
  shippedZip?: string;
}

const JSON_COLUMNS = {
  brief: "brief_json",
  content: "content_json",
  assets: "assets_json",
  audio: "audio_json",
  captions: "captions_json",
  qa: "qa_json",
  outputs: "outputs_json",
} as const satisfies Partial<Record<keyof PieceUpdate, string>>;

const TEXT_COLUMNS = {
  thumbnail: "thumbnail",
  shippedZip: "shipped_zip",
} as const satisfies Partial<Record<keyof PieceUpdate, string>>;

/** Statuses that no later write may change, for example when someone cancels during a render. */
const NOT_FINAL = "status NOT IN ('cancelled', 'posted', 'error')";

type Row = Record<string, unknown>;
const text = (value: unknown): string | undefined => (value == null ? undefined : String(value));

function toPiece(row: Row): Piece {
  const audio = parseColumn<{ voice?: VoiceTrack; mix?: AudioMix }>(row.audio_json, {});
  return {
    id: String(row.id),
    contentId: String(row.content_id),
    ctaToken: String(row.cta_token),
    brandId: String(row.brand_id),
    format: row.format as Format,
    topic: String(row.topic),
    brief: parseColumn<Brief>(row.brief_json, { topic: String(row.topic) }),
    autonomy: row.autonomy as Autonomy,
    seriesId: text(row.series_id),
    ideaId: text(row.idea_id),
    postAt: text(row.post_at),
    publish: parseColumn<PublishTarget | undefined>(row.publish_json, undefined),
    status: row.status as PieceStatus,
    currentStep: row.current_step as Piece["currentStep"],
    content: parseColumn<Content | undefined>(row.content_json, undefined),
    assets: parseColumn<AssetRef[]>(row.assets_json, []),
    voice: audio.voice,
    audioMix: audio.mix,
    thumbnail: text(row.thumbnail),
    captions: parseColumn<Captions | undefined>(row.captions_json, undefined),
    qa: parseColumn<QaResult | undefined>(row.qa_json, undefined),
    outputs: parseColumn<OutputFile[]>(row.outputs_json, []),
    shippedZip: text(row.shipped_zip),
    aiUsage: parseColumn<AiUsage[]>(row.ai_usage_json, []),
    error: text(row.error),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export type PieceStore = ReturnType<typeof createPieceStore>;

export function createPieceStore(db: Db) {
  const now = () => new Date().toISOString();

  return {
    create(input: NewPiece): string {
      const id = randomUUID();
      if (input.postAt !== undefined && !Number.isFinite(Date.parse(input.postAt))) {
        throw new Error("postAt must be a valid date and time");
      }
      const createdAt = now();
      db.prepare(
        `INSERT INTO pieces (id, content_id, cta_token, brand_id, format, topic, autonomy,
           series_id, idea_id, post_at, publish_json, status, current_step, brief_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'brief', ?, ?, ?)`,
      ).run(
        id,
        id,
        // The outreach agent reads the token up to the first character that is not a letter, a digit,
        // "_" or "-". Hexadecimal digits are always safe.
        randomUUID().replaceAll("-", ""),
        input.brandId,
        input.format,
        input.topic,
        input.autonomy ?? "REVIEW",
        input.seriesId ?? null,
        input.ideaId ?? null,
        input.postAt ? new Date(input.postAt).toISOString() : null,
        input.publish ? JSON.stringify(input.publish) : null,
        JSON.stringify({ ...input.brief, topic: input.topic }),
        createdAt,
        createdAt,
      );
      return id;
    },

    load(id: string): Piece | null {
      const row = db.prepare("SELECT * FROM pieces WHERE id = ?").get(id) as Row | undefined;
      return row ? toPiece(row) : null;
    },

    recent(limit = 50): Piece[] {
      const rows = db
        .prepare("SELECT * FROM pieces ORDER BY updated_at DESC, id LIMIT ?")
        .all(limit) as Row[];
      return rows.map(toPiece);
    },

    /** Pieces that still have something to do, or that wait for a person. */
    unfinished(): Piece[] {
      const rows = db
        .prepare(`SELECT * FROM pieces WHERE ${NOT_FINAL} AND current_step <> 'done' ORDER BY updated_at`)
        .all() as Row[];
      return rows.map(toPiece);
    },

    /** Failed pieces, with the number of times they were already retried without a person. */
    failed(): { id: string; retries: number; failedAt: number }[] {
      const rows = db
        .prepare("SELECT id, auto_retry_count, updated_at FROM pieces WHERE status = 'error' ORDER BY updated_at")
        .all() as Row[];
      return rows.map((row) => ({
        id: String(row.id),
        retries: Number(row.auto_retry_count),
        failedAt: Date.parse(String(row.updated_at)),
      }));
    },

    /** Store the result of a step and move on. Returns false when the piece is already final. */
    advance(id: string, next: Step | "done", status: PieceStatus, update: PieceUpdate = {}): boolean {
      const set = ["status = ?", "current_step = ?", "updated_at = ?"];
      const values: unknown[] = [status, next, now()];
      for (const [key, column] of Object.entries(JSON_COLUMNS)) {
        const value = update[key as keyof typeof JSON_COLUMNS];
        if (value !== undefined) {
          set.push(`${column} = ?`);
          values.push(JSON.stringify(value));
        }
      }
      for (const [key, column] of Object.entries(TEXT_COLUMNS)) {
        const value = update[key as keyof typeof TEXT_COLUMNS];
        if (value !== undefined) {
          set.push(`${column} = ?`);
          values.push(value);
        }
      }
      return (
        db.prepare(`UPDATE pieces SET ${set.join(", ")} WHERE id = ? AND ${NOT_FINAL}`).run(...values, id)
          .changes > 0
      );
    },

    fail(id: string, message: string): void {
      db.prepare(`UPDATE pieces SET status = 'error', error = ?, updated_at = ? WHERE id = ? AND ${NOT_FINAL}`).run(
        message,
        now(),
        id,
      );
    },

    /** A person says yes. This is stored with the piece, so neither a restart nor a lost job forgets it. */
    approve(id: string): boolean {
      return (
        db
          .prepare(`UPDATE pieces SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'qa_pass' AND autonomy = 'REVIEW'`)
          .run(now(), id).changes > 0
      );
    },

    cancel(id: string): boolean {
      return (
        db
          .prepare(
            `UPDATE pieces SET status = 'cancelled', current_step = 'done', updated_at = ? WHERE id = ? AND ${NOT_FINAL}`,
          )
          .run(now(), id).changes > 0
      );
    },

    /**
     * Cancel the pieces of a series that would go out by themselves. Pieces in review stay: a person
     * decides about those anyway. `runPiece` sees the change before its next step. Returns how many
     * were cancelled.
     */
    cancelSeries(seriesId: string): number {
      return db
        .prepare(
          `UPDATE pieces SET status = 'cancelled', current_step = 'done', updated_at = ?
           WHERE series_id = ? AND autonomy = 'SILENT' AND ${NOT_FINAL} AND current_step <> 'done'`,
        )
        .run(now(), seriesId).changes;
    },

    /**
     * Send a piece back. After a failed quality check only the content is written again; after a
     * person asks for another version everything starts over.
     */
    reset(id: string, reason: "qa_fail" | "user_request"): void {
      const step = reason === "qa_fail" ? "derive" : "brief";
      db.prepare(
        `UPDATE pieces SET current_step = ?, status = 'queued', updated_at = ?, content_json = NULL,
           assets_json = NULL, audio_json = NULL, thumbnail = NULL, captions_json = NULL,
           qa_json = NULL, outputs_json = NULL
         WHERE id = ? AND ${NOT_FINAL}`,
      ).run(step, now(), id);
    },

    /** Make a failed piece runnable again from the step that failed, keeping all earlier results. */
    retryFromError(id: string, automatic = false): boolean {
      return (
        db
          .prepare(
            `UPDATE pieces SET status = 'queued', error = NULL, updated_at = ?,
               auto_retry_count = ${automatic ? "auto_retry_count + 1" : "0"}
             WHERE id = ? AND status = 'error'`,
          )
          .run(now(), id).changes > 0
      );
    },

    /** Written straight away, whatever happens to the step, because the tokens have been spent. */
    recordAiUse(id: string, use: Omit<AiUsage, "calls">): void {
      db.transaction(() => {
        const row = db.prepare("SELECT ai_usage_json FROM pieces WHERE id = ?").get(id) as Row | undefined;
        if (!row) return;
        const usage = parseColumn<AiUsage[]>(row.ai_usage_json, []);
        const same = usage.find(
          (entry) => entry.step === use.step && entry.provider === use.provider && entry.model === use.model,
        );
        if (same) {
          same.calls += 1;
          same.inputTokens += use.inputTokens;
          same.outputTokens += use.outputTokens;
        } else {
          usage.push({ ...use, calls: 1 });
        }
        db.prepare("UPDATE pieces SET ai_usage_json = ? WHERE id = ?").run(JSON.stringify(usage), id);
      })();
    },
  };
}
