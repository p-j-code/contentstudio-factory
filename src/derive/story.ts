// Writes a story: a few full-screen frames that play like a short video.
import { asNumber, asRecords, asText, extractJson } from "../ai/json.ts";
import type { Brand, Brief, Scene } from "../types.ts";
import { ask, describeBrief, parsePlan, shorten, type DeriveDeps, type PlanStep } from "./ask.ts";

const MAX_FRAMES = 10;
const MAX_WORDS = 16;

const DEFAULT_PLAN: PlanStep[] = [
  { role: "hook", intent: "open with a question" },
  { role: "content", intent: "give the answer" },
  { role: "cta", intent: "ask for one thing" },
];

const planPrompt = (brief: Brief) => `Plan a story of 3 to 5 frames. Only the outline, no final text yet.

${describeBrief(brief)}

The first frame is the hook, the last one the call to action.
Return only JSON: {"arc": [{"type": "hook", "intent": "..."}]}`;

const framesPrompt = (brief: Brief, plan: PlanStep[]) => `Write the frames for this story.

${describeBrief(brief)}
Plan: ${JSON.stringify(plan)}

- layout: "text-center" when the words matter most, "full-bleed" for a photo behind the words.
- text: two lines separated by \\n. First a headline of at most 7 words, then a supporting line of at most 12. The last frame has only a headline.
- audioSync: one spoken sentence of at most 14 words that adds something to the text.
- durationSec: 1 to 10.
- imageQuery: a concrete search phrase, only for "full-bleed".

Return only a JSON array: [{"layout": "text-center", "text": "Headline\\nLine", "audioSync": "...", "durationSec": 4}]`;

export function parseFrames(answer: string): Scene[] {
  const frames = asRecords(extractJson(answer, "array")).filter((frame) => asText(frame.text)).slice(0, MAX_FRAMES);
  return frames.map((frame, index) => {
    const [headline = "", ...rest] = asText(frame.text)!.split("\n").map((line) => line.trim().replaceAll("|", "/"));
    const line = rest.filter(Boolean).join(" ");
    const photo = frame.layout === "full-bleed" ? (asText(frame.imageQuery) ?? headline) : undefined;
    const spoken = asText(frame.audioSync);
    return {
      scene: index + 1,
      durationMs: Math.min(10, Math.max(1, asNumber(frame.durationSec) ?? 5)) * 1000,
      composition: "SOLO",
      sources: [
        photo
          ? { slot: "primary", type: "STOCK-IMAGE", assetDetails: photo }
          : { slot: "primary", type: "CARD", assetDetails: "card:headline" },
      ],
      textOverlay: line ? `${headline} | ${line}` : headline,
      transition: index === 0 ? "cut" : "fade",
      ...(spoken && { audioSync: shorten(spoken, MAX_WORDS) }),
    } satisfies Scene;
  });
}

export async function deriveStory(brief: Brief, brand: Brand, deps: DeriveDeps): Promise<{ scenes: Scene[] }> {
  const plan = parsePlan(await ask("story-plan", "You plan stories for social media.", planPrompt(brief), brand, deps), "arc", DEFAULT_PLAN);
  const scenes = parseFrames(await ask("story-scenes", "You write stories for social media.", framesPrompt(brief, plan), brand, deps));
  if (scenes.length < 2) throw new Error("the model returned fewer than two usable frames");
  return { scenes };
}
