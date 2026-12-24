// The control API. The social poster's dashboard calls it to order pieces, to retry them and to manage
// series. docs/control-api.md describes every route.
import { z } from "zod";
import type { RunPrompt } from "../ai/text.ts";
import { getBrand, listBrands, publishTargetFor } from "../brand/brands.ts";
import { createIdeas } from "../ideation/board.ts";
import { errorText, log } from "../log.ts";
import { isHeld } from "../pipeline/pipeline.ts";
import { stageOf } from "../queues/handler.ts";
import type { PieceQueues } from "../queues/queues.ts";
import { runSeries } from "../series/runner.ts";
import { nextSlot, plannedSlot } from "../series/schedule.ts";
import type { Db } from "../state/db.ts";
import { createIdeaStore } from "../state/ideas.ts";
import { createPieceStore, type NewPiece } from "../state/pieces.ts";
import { createSeriesStore } from "../state/series.ts";
import { AUTONOMIES, FORMATS, type Piece, type Series } from "../types.ts";
import { HttpError, ok, type ApiRequest, type Route } from "./http.ts";
import { idempotent } from "./idempotency.ts";

export interface ApiDeps {
  db: Db;
  queues: PieceQueues & { ping(): Promise<void> };
  run?: RunPrompt;
}

const upper = (value: unknown) => (typeof value === "string" ? value.toUpperCase() : value);
const text = (max: number) => z.string().trim().min(1).max(max);
const wholeNumber = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const format = z.preprocess(upper, z.enum(FORMATS));

const generateSchema = z.object({
  topic: text(300).optional(),
  format: format.optional(),
  count: wholeNumber(1, 15).default(1),
  autonomy: z.preprocess(upper, z.enum(AUTONOMIES)).default("REVIEW"),
  brandId: text(40).optional(),
  pillar: text(80).optional(),
});
const seriesSchema = z.object({
  name: text(120),
  pillar: text(80),
  cadence: text(20),
  formatPlan: z.array(format).min(1).max(20),
  topicSource: z.string().optional(),
  topicList: z.array(text(300)).max(500).optional(),
  topicMode: z.string().optional(),
  autonomy: z.preprocess(upper, z.enum(AUTONOMIES)).optional(),
  postHourIST: wholeNumber(0, 23).optional(),
  generationLeadMinutes: wholeNumber(0, 1439).optional(),
  brandId: text(40).optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  throw new HttpError(400, result.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "));
}

const pieceView = (piece: Piece) => ({
  id: piece.id,
  brandId: piece.brandId,
  topic: piece.topic,
  format: piece.format,
  status: piece.status,
  current_step: piece.currentStep,
  autonomy: piece.autonomy,
  seriesId: piece.seriesId ?? null,
  post_at: piece.postAt ?? null,
  error: piece.error ?? null,
  issues: piece.qa?.issues ?? [],
  warnings: piece.qa?.warnings ?? [],
  created_at: piece.createdAt,
  updated_at: piece.updatedAt,
});

export function createRoutes({ db, queues, run }: ApiDeps): Route[] {
  const pieces = createPieceStore(db);
  const series = createSeriesStore(db);

  const pieceOf = (request: ApiRequest): Piece => {
    const piece = pieces.load(request.params.id!);
    if (!piece) throw new HttpError(404, "there is no such piece");
    return piece;
  };
  const seriesOf = (request: ApiRequest): Series => {
    const found = series.load(request.params.id!);
    if (!found) throw new HttpError(404, "there is no such series");
    return found;
  };
  /** The piece is safe in SQLite. If Redis is away, recovery adds the job later. */
  const queue = async (id: string): Promise<void> => {
    const stage = stageOf(pieces.load(id)!);
    if (!stage) return;
    await queues.add(stage, { pieceId: id }).catch((err: unknown) =>
      log.warn("api", "could not queue the piece yet", { piece: id, error: errorText(err) }),
    );
  };

  return [
    { method: "GET", path: "/brands", handle: () => ok({ brands: listBrands().map(({ id, name, pillars, language }) => ({ id, name, pillars, language })) }) },
    {
      method: "GET",
      path: "/pillars",
      handle: ({ query }) => {
        const label = (id: string) => id.replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase());
        return ok({ pillars: getBrand(query.get("brandId") ?? undefined).pillars.map((id) => ({ id, label: label(id) })) });
      },
    },
    {
      method: "GET",
      path: "/pieces",
      handle: ({ query }) => {
        const limit = parse(wholeNumber(1, 200), query.get("limit") ?? 50);
        return ok({ pieces: pieces.recent(limit).map(pieceView) });
      },
    },
    {
      method: "POST",
      path: "/generate",
      handle: (request) =>
        idempotent(db, "generate", request, async (save) => {
          const order = parse(generateSchema, request.body);
          const brand = getBrand(order.brandId);
          const base = { brandId: brand.id, autonomy: order.autonomy };
          let drafts: Pick<NewPiece, "topic" | "format" | "brief" | "ideaId">[];
          if (order.count === 1 && order.topic) {
            drafts = [{ topic: order.topic, format: order.format ?? "REEL", brief: { pillar: order.pillar } }];
          } else {
            // Several pieces, or no topic: ask for ideas and make one piece from each.
            const query = order.topic ?? brand.industry ?? brand.name;
            const ideas = await createIdeas({ query, count: order.count, pillar: order.pillar }, brand, createIdeaStore(db), { run });
            drafts = ideas.map(({ id, topic, format: suggested, pillar, angle }) => ({
              topic,
              format: order.format ?? suggested,
              brief: { pillar, angle },
              ideaId: id,
            }));
          }
          const response = db.transaction(() => {
            const pieceIds = drafts.map((draft) => pieces.create({ ...base, ...draft, publish: publishTargetFor(brand, draft.format) }));
            const created = ok({ pieceIds });
            save(created);
            return created;
          })();
          for (const id of response.body.pieceIds as string[]) await queue(id);
          return response;
        }),
    },
    {
      method: "POST",
      path: "/pieces/:id/approve",
      handle: async (request) => {
        const piece = pieceOf(request);
        if (!pieces.approve(piece.id)) throw new HttpError(409, `a piece with status "${piece.status}" cannot be approved`);
        await queue(piece.id);
        return ok({ ok: true });
      },
    },
    {
      method: "POST",
      path: "/pieces/:id/regenerate",
      handle: async (request) => {
        const piece = pieceOf(request);
        // Only while it waits for a person. Otherwise a worker may be busy with the old version.
        if (!isHeld(piece)) throw new HttpError(409, `a piece with status "${piece.status}" cannot be made again`);
        pieces.reset(piece.id, piece.status === "qa_fail" ? "qa_fail" : "user_request");
        await queue(piece.id);
        return ok({ ok: true });
      },
    },
    {
      method: "POST",
      path: "/pieces/:id/reject",
      handle: (request) => {
        const piece = pieceOf(request);
        if (!pieces.cancel(piece.id)) throw new HttpError(409, `a piece with status "${piece.status}" cannot be rejected`);
        return ok({ ok: true });
      },
    },
    {
      method: "POST",
      path: "/pieces/:id/retry",
      handle: async (request) => {
        const piece = pieceOf(request);
        if (!pieces.retryFromError(piece.id)) throw new HttpError(409, `a piece with status "${piece.status}" has nothing to retry`);
        await queue(piece.id);
        return ok({ ok: true });
      },
    },
    { method: "GET", path: "/series", handle: () => ok({ series: series.list() }) },
    {
      method: "POST",
      path: "/series",
      handle: (request) =>
        idempotent(db, "series", request, async (save) => {
          const order = parse(seriesSchema, request.body);
          const brand = getBrand(order.brandId);
          return db.transaction(() => {
            const id = series.create({ ...order, brandId: brand.id });
            const { generateAt, postAt } = nextSlot(series.load(id)!, new Date());
            series.setNextRunAt(id, generateAt.toISOString());
            const response = ok({ id, nextRunAt: generateAt.toISOString(), postAt: postAt.toISOString() });
            save(response);
            return response;
          })();
        }),
    },
    {
      method: "POST",
      path: "/series/:id/pause",
      handle: (request) => {
        const { id } = seriesOf(request);
        const paused = parse(z.preprocess((value) => (value === "true" ? true : value === "false" ? false : value), z.boolean()), request.body.paused ?? true);
        return db.transaction(() => {
          series.setPaused(id, paused);
          if (paused) return ok({ ok: true, paused, cancelledPieces: pieces.cancelSeries(id) });
          const { generateAt } = nextSlot(series.load(id)!, new Date());
          series.setNextRunAt(id, generateAt.toISOString());
          return ok({ ok: true, paused, nextRunAt: generateAt.toISOString() });
        })();
      },
    },
    {
      method: "POST",
      path: "/series/:id/run",
      handle: (request) =>
        idempotent(db, `series/${request.params.id}/run`, request, async (save) => {
          const found = seriesOf(request);
          if (found.paused) throw new HttpError(409, "the series is paused");
          const pieceId = await runSeries(found.id, plannedSlot(found, new Date()), { db, queues, run }, (created) => save(ok({ ok: true, pieceId: created })));
          return ok({ ok: true, pieceId });
        }),
    },
    {
      method: "POST",
      path: "/series/:id/delete",
      handle: (request) => {
        const { id } = seriesOf(request);
        return db.transaction(() => {
          const cancelledPieces = pieces.cancelSeries(id);
          series.delete(id);
          return ok({ ok: true, cancelledPieces });
        })();
      },
    },
  ];
}
