// Every format is written in two calls: first a plan with the order of ideas, then the text for it.
// One call for both gives weaker openings, because the model starts writing before it knows the end.
import type { PromptAnswer, PromptInput, PromptTask, RunPrompt } from "../ai/text.ts";
import { asRecords, asText, extractJson } from "../ai/json.ts";
import { brandContext } from "../brand/prompt.ts";
import type { Brand, Brief } from "../types.ts";

export interface DeriveDeps {
  run: RunPrompt;
  onAnswer?: (answer: PromptAnswer) => void;
}

export async function ask(task: PromptTask, role: string, prompt: string, brand: Brand, deps: DeriveDeps): Promise<string> {
  const input: PromptInput = { task, system: `${role}\n${brandContext(brand)}`, prompt };
  const answer = await deps.run(input);
  deps.onAnswer?.(answer);
  return answer.text;
}

export const describeBrief = (brief: Brief): string =>
  [`Topic: ${brief.topic}`, brief.angle && `Angle: ${brief.angle}`, brief.pillar && `Content pillar: ${brief.pillar}`]
    .filter(Boolean)
    .join("\n");

export interface PlanStep {
  role: string;
  intent: string;
}

/** The steps of a plan. A model that answers nonsense here is not worth a retry: a plain outline works. */
export function parsePlan(answer: string, listName: string, fallback: PlanStep[]): PlanStep[] {
  const plan = extractJson(answer, "object") as Record<string, unknown> | null;
  const steps = asRecords(plan?.[listName]).map((step) => ({
    role: asText(step.beat) ?? asText(step.role) ?? asText(step.type) ?? "content",
    intent: asText(step.intent) ?? "",
  }));
  return steps.length >= 2 ? steps : fallback;
}

/** At most `maxWords` words, ending at a sentence if there is one in reach. */
export function shorten(line: string, maxWords: number): string {
  const words = line.trim().split(/\s+/);
  if (words.length <= maxWords) return line.trim();
  const cut = words.slice(0, maxWords).join(" ");
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > cut.length / 2 ? cut.slice(0, end + 1) : `${cut.replace(/[\s,;:–—-]+$/, "")}.`;
}
