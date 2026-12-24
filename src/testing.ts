// Shared by the tests.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getBrand } from "./brand/brands.ts";
import type { PieceJob, PieceQueues, Stage } from "./queues/queues.ts";
import { openDb } from "./state/db.ts";
import type { Captions, Piece, Scene } from "./types.ts";

export const acme = () => getBrand("acme");
export const memoryDb = () => openDb(":memory:");

const tempDirs: string[] = [];
process.on("exit", () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});
/** An empty folder that is deleted when the test file is done. */
export function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "factory-test-"));
  tempDirs.push(dir);
  return dir;
}

/** Set environment variables for one test and put the old values back afterwards. */
export function withEnv(t: { after(fn: () => void): void }, values: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    t.after(() => {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    });
  }
}

export function fakeQueues() {
  const added: ({ stage: Stage } & PieceJob)[] = [];
  const queues: PieceQueues & { ping(): Promise<void> } = {
    add: async (stage, job) => void added.push({ stage, ...job }),
    ping: async () => {},
  };
  return { queues, added };
}

export const scene = (over: Partial<Scene> = {}): Scene => ({
  scene: 1,
  durationMs: 4000,
  composition: "SOLO",
  sources: [{ slot: "primary", type: "CARD", cardId: "headline" }],
  textOverlay: "Weigh the flour",
  ...over,
});

export const captions = (): Captions => ({
  text: "Weigh the flour.",
  hashtags: ["#bread"],
  perPlatform: [
    { platform: "instagram", text: "Weigh the flour.", hashtags: ["#bread", "#punebakers"] },
    { platform: "facebook", text: "Weigh the flour, every time." },
    { platform: "linkedin", text: "Why weighing beats scooping." },
    { platform: "youtube_title", text: "Weigh your flour" },
    { platform: "youtube_description", text: "Cups differ, grams do not." },
    { platform: "telegram", text: "Weigh it." },
  ],
});

export const piece = (over: Partial<Piece> = {}): Piece => ({
  id: "2026-01-15-bread-storage",
  contentId: "2026-01-15-bread-storage",
  ctaToken: "bread_storage_01",
  brandId: "acme",
  format: "REEL",
  topic: "Where to keep bread",
  brief: { topic: "Where to keep bread", pillar: "education" },
  autonomy: "REVIEW",
  status: "qa_pass",
  currentStep: "render",
  content: { scenes: [scene({ textOverlay: "Why does bread go stale?" })] },
  assets: [],
  captions: captions(),
  outputs: [],
  aiUsage: [],
  createdAt: "2026-01-15T04:00:00.000Z",
  updatedAt: "2026-01-15T04:00:00.000Z",
  ...over,
});
