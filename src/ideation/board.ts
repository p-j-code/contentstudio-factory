// The idea board: ask for a batch of topics, score them, keep them.
import { randomUUID } from "node:crypto";
import { runPrompt, type RunPrompt } from "../ai/text.ts";
import { ask } from "../derive/ask.ts";
import { hookScore } from "../derive/hook.ts";
import type { IdeaStore } from "../state/ideas.ts";
import { FORMATS, type Brand, type Format, type IdeaCandidate } from "../types.ts";

export interface BoardRequest {
  /** What the ideas should be about. */
  query: string;
  count?: number;
  pillar?: string;
}

const MAX_IDEAS = 15;

const boardPrompt = (query: string, pillars: string[], count: number, recent: string[]) => `Suggest ${count} ideas for posts about "${query}".

Pillars: ${pillars.join(", ")}
Formats: REEL for one strong claim, CAROUSEL for steps and comparisons, STORY for one quick tip. Use at least two.
Each topic is specific and written as an opening line that makes someone stop: a question, a number or a challenge.
${recent.length > 0 ? `\nDo not repeat these:\n${recent.map((topic) => `- ${topic}`).join("\n")}\n` : ""}
Answer with exactly this block per idea and nothing else:
===IDEA 1===
TOPIC: ...
PILLAR: ...
ANGLE: ...
FORMAT: REEL`;

export interface ParsedIdea {
  topic: string;
  pillar?: string;
  angle?: string;
  format: Format;
}

/** Blocks without a topic are skipped. */
export function parseIdeas(answer: string): ParsedIdea[] {
  return answer
    .split(/^===\s*IDEA\s*\d+\s*===\s*$/im)
    .slice(1)
    .flatMap((block): ParsedIdea[] => {
      const field = (name: string) => new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, "im").exec(block)?.[1]?.trim();
      const topic = field("TOPIC");
      const format = field("FORMAT")?.toUpperCase();
      return topic
        ? [{ topic, pillar: field("PILLAR"), angle: field("ANGLE"), format: FORMATS.find((name) => name === format) ?? "REEL" }]
        : [];
    });
}

/** The best openings first. */
export async function createIdeas(
  request: BoardRequest,
  brand: Brand,
  store: IdeaStore,
  deps: { run?: RunPrompt } = {},
): Promise<IdeaCandidate[]> {
  const count = Math.min(MAX_IDEAS, Math.max(1, Math.round(request.count ?? 8)));
  const known = store.recent(brand.id).map((idea) => idea.topic);
  const pillars = request.pillar ? [request.pillar] : brand.pillars;
  const prompt = boardPrompt(request.query, pillars, count, known.slice(0, 30));
  const answer = await ask("ideas", "You plan content for social media.", prompt, brand, { run: deps.run ?? runPrompt });

  const batchId = randomUUID();
  const createdAt = new Date().toISOString();
  const ideas = parseIdeas(answer)
    .slice(0, count)
    .map((idea) => ({
      ...idea,
      id: randomUUID(),
      brandId: brand.id,
      batchId,
      pillar: idea.pillar && pillars.includes(idea.pillar) ? idea.pillar : pillars[0],
      hookScore: hookScore(idea.topic),
      createdAt,
    }))
    .sort((a, b) => b.hookScore - a.hookScore);
  if (ideas.length === 0) throw new Error("the model returned no usable ideas");
  store.createBatch(ideas);
  return ideas;
}
