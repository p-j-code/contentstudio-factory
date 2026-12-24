import { randomUUID } from "node:crypto";
import {
  AUTONOMIES,
  CADENCES,
  FORMATS,
  type Autonomy,
  type Cadence,
  type Format,
  type Series,
} from "../types.ts";
import type { Db } from "./db.ts";
import { parseColumn } from "./json.ts";

export const DEFAULT_POST_HOUR_IST = 9;
export const MAX_GENERATION_LEAD_MINUTES = 1439;

export interface NewSeries {
  brandId: string;
  name: string;
  pillar: string;
  cadence: string;
  formatPlan: string[];
  topicSource?: string;
  topicList?: string[];
  topicMode?: string;
  autonomy?: string;
  postHourIST?: number;
  generationLeadMinutes?: number;
}

/** The request was understood but is not valid. The control API answers with 400. */
export class InvalidSeriesError extends Error {
  override name = "InvalidSeriesError";
}

/** The form in which a topic is stored. */
export function cleanTopic(topic: string): string {
  return topic.normalize("NFKC").trim().replace(/\s+/gu, " ");
}
/** The form in which two topics are compared. */
export function topicKey(topic: string): string {
  return cleanTopic(topic).toLocaleLowerCase("en-US");
}
function uniqueTopics(topics: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const raw of topics) {
    const topic = cleanTopic(raw);
    if (topic && !byKey.has(topicKey(topic))) byKey.set(topicKey(topic), topic);
  }
  return [...byKey.values()];
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T, field: string): T {
  if (value === undefined) return fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new InvalidSeriesError(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return value as T;
}
function integer(value: number | undefined, fallback: number, max: number, field: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new InvalidSeriesError(`${field} must be a whole number from 0 to ${max}`);
  }
  return value;
}

type Row = Record<string, unknown>;
const toSeries = (row: Row): Series => ({
  id: String(row.id),
  brandId: String(row.brand_id),
  name: String(row.name),
  pillar: String(row.pillar),
  cadence: row.cadence as Cadence,
  formatPlan: parseColumn<Format[]>(row.format_plan_json, []),
  topicSource: row.topic_source as Series["topicSource"],
  topicList: parseColumn<string[]>(row.topic_list_json, []),
  topicMode: row.topic_mode as Series["topicMode"],
  autonomy: row.autonomy as Autonomy,
  postHourIST: Number(row.post_hour_ist),
  generationLeadMinutes: Number(row.generation_lead_minutes),
  usedTopics: parseColumn<string[]>(row.used_topics_json, []),
  runCount: Number(row.run_count),
  paused: row.paused === 1,
  nextRunAt: row.next_run_at == null ? undefined : String(row.next_run_at),
  createdAt: String(row.created_at),
});

export type SeriesStore = ReturnType<typeof createSeriesStore>;

export function createSeriesStore(db: Db) {
  const load = (id: string): Series | null => {
    const row = db.prepare("SELECT * FROM series WHERE id = ?").get(id) as Row | undefined;
    return row ? toSeries(row) : null;
  };

  return {
    load,

    create(input: NewSeries): string {
      if (!input.name.trim()) throw new InvalidSeriesError("name is required");
      if (!input.pillar.trim()) throw new InvalidSeriesError("pillar is required");
      const cadence = oneOf(input.cadence, CADENCES, "daily", "cadence");
      if (input.formatPlan.length === 0) throw new InvalidSeriesError("formatPlan needs at least one format");
      const formatPlan = input.formatPlan.map((format) => oneOf(format, FORMATS, "REEL", "formatPlan"));
      const topicSource = oneOf(input.topicSource, ["pillar-auto", "list"] as const, "pillar-auto", "topicSource");
      const topicMode = oneOf(input.topicMode, ["rotate", "repeat"] as const, "rotate", "topicMode");
      const autonomy = oneOf(input.autonomy, AUTONOMIES, "REVIEW", "autonomy");
      const topicList = uniqueTopics(input.topicList ?? []);
      if (topicSource === "list" && topicList.length === 0) {
        throw new InvalidSeriesError("topicList is required when topicSource is \"list\"");
      }
      if (topicMode === "repeat" && topicSource !== "list") {
        throw new InvalidSeriesError("topicMode \"repeat\" needs topicSource \"list\": there is nothing to repeat");
      }
      const postHour = integer(input.postHourIST, DEFAULT_POST_HOUR_IST, 23, "postHourIST");
      const lead = integer(input.generationLeadMinutes, 0, MAX_GENERATION_LEAD_MINUTES, "generationLeadMinutes");

      const id = randomUUID();
      db.prepare(
        `INSERT INTO series (id, brand_id, name, pillar, cadence, format_plan_json, topic_source,
           topic_list_json, topic_mode, autonomy, post_hour_ist, generation_lead_minutes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.brandId,
        input.name.trim(),
        input.pillar.trim(),
        cadence,
        JSON.stringify(formatPlan),
        topicSource,
        JSON.stringify(topicList),
        topicMode,
        autonomy,
        postHour,
        lead,
        new Date().toISOString(),
      );
      return id;
    },

    list(): Series[] {
      return (db.prepare("SELECT * FROM series ORDER BY created_at DESC, id").all() as Row[]).map(toSeries);
    },

    /** Remember the topic and count the run. Called once per run, after the piece was queued. */
    recordRun(id: string, topic: string): void {
      db.transaction(() => {
        const series = load(id);
        if (!series) return;
        db.prepare("UPDATE series SET used_topics_json = ?, run_count = run_count + 1 WHERE id = ?").run(
          JSON.stringify(uniqueTopics([...series.usedTopics, topic])),
          id,
        );
      })();
    },

    setNextRunAt(id: string, at: string): void {
      db.prepare("UPDATE series SET next_run_at = ? WHERE id = ?").run(at, id);
    },

    setPaused(id: string, paused: boolean): void {
      db.prepare("UPDATE series SET paused = ? WHERE id = ?").run(paused ? 1 : 0, id);
    },

    delete(id: string): void {
      db.prepare("DELETE FROM series WHERE id = ?").run(id);
    },
  };
}
