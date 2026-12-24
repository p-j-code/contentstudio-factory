// The way of a piece from an idea to a finished folder:
//
//   brief → derive → assets → audio → thumbnail → captions → qa → render → post
//
// The current step is stored with the piece. `runPiece` starts there, whatever happened before, and
// writes each result together with the move to the next step. So a crash, a retry and a normal run
// are all the same code.
import path from "node:path";
import { runPrompt, type RunPrompt } from "../ai/text.ts";
import { resolveAssets } from "../assets/resolve.ts";
import { planAudio } from "../audio/audioMix.ts";
import { assertEnoughVoice, synthesizeVoice } from "../audio/speech.ts";
import { getBrand } from "../brand/brands.ts";
import { writeCaptions } from "../captions/captions.ts";
import { config } from "../config.ts";
import type { DeriveDeps } from "../derive/ask.ts";
import { derive } from "../derive/index.ts";
import { log } from "../log.ts";
import { buildFolder } from "../post/folder.ts";
import { handOver } from "../post/handOver.ts";
import { checkPiece } from "../qa/checks.ts";
import { exportReel } from "../render/exportReel.ts";
import { renderCarousel, renderCover } from "../render/slides.ts";
import { getDb } from "../state/db.ts";
import { createPieceStore, type PieceStore, type PieceUpdate } from "../state/pieces.ts";
import { cardsOf, scenesOf, STEPS, type Brand, type OutputFile, type Piece, type PieceStatus, type Step } from "../types.ts";

export interface PipelineDeps {
  pieces?: PieceStore;
  run?: RunPrompt;
  /** Replaces single steps in tests, so that they need neither Chrome nor ffmpeg. */
  steps?: Partial<Record<Step, StepFunction>>;
}
export interface RunOptions {
  /** Leave the piece at this step for another worker. */
  stopBefore?: Step;
}

interface Context {
  piece: Piece;
  brand: Brand;
  /** The working folder of this piece. */
  dir: string;
  ai: DeriveDeps;
}
interface StepResult {
  status: PieceStatus;
  update?: PieceUpdate;
  /** Where to go instead of the next step. */
  next?: Step | "done";
}
export type StepFunction = (context: Context) => Promise<StepResult>;

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`the piece has no ${what}, although an earlier step should have made it`);
  return value;
}

const STEP_FUNCTIONS: Record<Step, StepFunction> = {
  brief: async ({ piece, brand }) => ({
    status: "briefed",
    update: { brief: { ...piece.brief, topic: piece.topic, pillar: piece.brief.pillar ?? brand.pillars[0] } },
  }),

  derive: async ({ piece, brand, ai }) => ({
    status: "derived",
    update: { content: await derive(piece.format, piece.brief, brand, ai) },
  }),

  assets: async ({ piece, brand, dir }) => ({
    status: "assets_ready",
    update: await resolveAssets(required(piece.content, "content"), brand, path.join(dir, "assets")),
  }),

  audio: async ({ piece, brand, dir }) => {
    if (piece.format === "CAROUSEL") return { status: "audio_ready" };
    const scenes = scenesOf(required(piece.content, "content"));
    const voice = await synthesizeVoice(scenes, brand, path.join(dir, "voice"));
    assertEnoughVoice(scenes, voice);
    // A story may be short. A reel is held to a minimum length.
    const planned = planAudio(scenes, voice, brand, piece.format === "STORY" ? { minTotalMs: 0 } : {});
    return { status: "audio_ready", update: { content: { scenes: planned.scenes }, audio: { voice, mix: planned.mix } } };
  },

  thumbnail: async ({ piece, brand, dir }) => {
    // Only a reel has a cover. A carousel opens with its first card.
    if (piece.format !== "REEL") return { status: "thumb_ready" };
    const image = scenesOf(piece.content).flatMap((scene) => scene.sources).find((source) => source.imagePath)?.imagePath;
    return { status: "thumb_ready", update: { thumbnail: await renderCover(piece.topic, brand, path.join(dir, "thumbnail.png"), image) } };
  },

  captions: async ({ piece, brand, ai }) => ({
    status: "captioned",
    update: { captions: await writeCaptions(piece.brief, piece.format, required(piece.content, "content"), brand, ai) },
  }),

  qa: async ({ piece }) => {
    const qa = checkPiece(piece);
    // A failed piece stays at this step until someone asks for another version.
    return qa.pass ? { status: "qa_pass", update: { qa } } : { status: "qa_fail", update: { qa }, next: "qa" };
  },

  render: async ({ piece, brand, dir }) => {
    const outputs: OutputFile[] = [];
    if (piece.format === "CAROUSEL") {
      const files = await renderCarousel(cardsOf(piece.content), brand, path.join(dir, "cards"));
      outputs.push(...files.map((file) => ({ kind: "card" as const, file })));
    } else {
      const file = path.join(dir, `${piece.format.toLowerCase()}.mp4`);
      await exportReel(scenesOf(piece.content), brand, file, { audio: piece.audioMix });
      outputs.push({ kind: piece.format === "STORY" ? "story" : "reel", file });
    }
    if (piece.thumbnail) outputs.push({ kind: "thumbnail", file: piece.thumbnail });
    // A draft ends here. It is written as finished in the same moment as its files, so there is no
    // point in time at which a restart could hand it over.
    return { status: "rendered", update: { outputs }, ...(piece.autonomy === "DRAFT" && { next: "done" as const }) };
  },

  post: async ({ piece, dir }) => {
    const folder = await buildFolder(piece, dir);
    return { status: "posted", update: { shippedZip: await handOver(folder, config.contentRoot()) } };
  },
};

/** Waiting for a person: checked, not yet approved. */
export const isHeld = (piece: Piece): boolean =>
  piece.status === "qa_fail" || (piece.status === "qa_pass" && piece.autonomy === "REVIEW");

/**
 * Run a piece from its current step until it is finished, held or at `stopBefore`. Errors are thrown;
 * the caller decides whether to try again or to store them with the piece.
 */
export async function runPiece(id: string, options: RunOptions = {}, deps: PipelineDeps = {}): Promise<Piece> {
  const pieces = deps.pieces ?? createPieceStore(getDb());
  const steps = { ...STEP_FUNCTIONS, ...deps.steps };

  for (;;) {
    // Load it again before every step: someone may have cancelled it in the meantime.
    const piece = pieces.load(id);
    if (!piece) throw new Error(`there is no piece ${id}`);
    const step = piece.currentStep;
    if (step === "done" || step === options.stopBefore || ["cancelled", "error"].includes(piece.status)) return piece;
    if (isHeld(piece)) return piece;

    const startedAt = Date.now();
    const result = await steps[step]({
      piece,
      brand: getBrand(piece.brandId),
      dir: path.join(config.outputRoot(), id),
      ai: {
        run: deps.run ?? runPrompt,
        onAnswer: ({ provider, model, inputTokens, outputTokens }) =>
          pieces.recordAiUse(id, { step, provider, model, inputTokens, outputTokens }),
      },
    });
    const next = result.next ?? STEPS[STEPS.indexOf(step) + 1] ?? "done";
    pieces.advance(id, next, result.status, result.update);
    log.info("pipeline", `${step} done`, { piece: id, status: result.status, ms: Date.now() - startedAt });
  }
}
