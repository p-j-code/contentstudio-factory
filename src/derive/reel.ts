// Writes the storyboard of a reel.
import { asNumber, asRecords, asText, extractJson } from "../ai/json.ts";
import { log } from "../log.ts";
import { cardIdIn, cardMenu } from "../render/cards/index.ts";
import { isTransition, TRANSITIONS } from "../render/transitions.ts";
import type { Brand, Brief, Composition, Scene, SceneSource, SourceType, SplitConfig } from "../types.ts";
import { ask, describeBrief, parsePlan, shorten, type DeriveDeps, type PlanStep } from "./ask.ts";
import { HOOK_READY, hookScore } from "./hook.ts";

const TOTAL_SEC = 28;
const MAX_SCENES = 8;
const SPOKEN_WORDS = { hook: 12, body: 18, cta: 16 };

const DEFAULT_PLAN: PlanStep[] = [
  { role: "hook", intent: "open with a question or a bold claim" },
  { role: "why", intent: "say what goes wrong without this" },
  { role: "re-hook", intent: "give the answer, with one surprise" },
  { role: "steps", intent: "show what to do" },
  { role: "cta", intent: "answer the opening and ask for one thing" },
];

const planPrompt = (brief: Brief) => `Plan a vertical video of about ${TOTAL_SEC} seconds. Only the outline, no final text yet.

${describeBrief(brief)}

Follow this arc, in 4 or 5 beats:
1. hook: a sharp question, a bold claim or a real stake that the viewer wants answered.
2. why: what goes wrong for people who do not know this.
3. One beat in the middle is called "re-hook". It opens a second question, because viewers leave there too.
4. payoff: the answer, the proof or the steps.
5. cta: one clear ask that closes the opening question.

Return only JSON:
{"totalDurationSec": ${TOTAL_SEC}, "scenes": [{"beat": "hook", "intent": "...", "approxDurationMs": 3000}]}`;

const scenesPrompt = (brief: Brief, plan: PlanStep[]) => `Turn this plan into a storyboard, one scene per beat.

${describeBrief(brief)}
Plan: ${JSON.stringify(plan)}

PICTURE
Every scene fills the whole frame ("composition": "SOLO", one source with slot "primary"). Source types:
- "CARD": an animated card. Put "card:<id>" in assetDetails.
- "STOCK-VIDEO" or "STOCK-IMAGE": real footage or a photo. Put a concrete search phrase in assetDetails.
- "AI-IMAGE": only if no photo could show it. Put a description in assetDetails.
Use at least one picture or video, and a different card for each card scene. The cards, and how to write textOverlay for them:
${cardMenu()}
On a photo or video, textOverlay is "Headline | optional line". It is never empty and never a search phrase.

At most one scene may show two things, when seeing both is the point:
- "SPLIT-VIEW": two photos or videos for a real comparison, never cards. Add a second source with slot "secondary" and "splitConfig": {"orientation": "vertical", "ratio": "50/50", "badge": "VS"}.
- "PIP": a card with a small video in a top corner. "splitConfig": {"position": "top-right", "size": "medium"}.

SCENE 1 decides whether anyone watches. Use card:hook-stamp, card:hook-word or a STOCK-VIDEO. Think of three openings (a question, a bold claim, a myth) and return only the strongest. Never open with "in this video", "today we" or a greeting.

VOICE
audioSync is exactly what is spoken: at most ${SPOKEN_WORDS.hook} words in scene 1, 13 to 16 in the others. Write "..." for a short pause. Say more than the text on screen, do not read it out.

TRANSITIONS: ${TRANSITIONS.join(", ")}. Vary them. Use "whip" and "punch" once at most.

Return only a JSON array:
[{"durationMs": 3000, "description": "...", "composition": "SOLO", "sources": [{"slot": "primary", "type": "CARD", "assetDetails": "card:hook-stamp"}], "textOverlay": "...", "transition": "cut", "audioSync": "..."}]`;

const SOURCE_TYPES: readonly string[] = ["CARD", "STOCK-IMAGE", "STOCK-VIDEO", "AI-IMAGE"] satisfies SourceType[];
const COMPOSITIONS: readonly string[] = ["SOLO", "PIP", "OVERLAY", "SPLIT-VIEW"] satisfies Composition[];

function parseSources(raw: unknown): SceneSource[] {
  return asRecords(raw)
    .slice(0, 2)
    .map((source, index) => {
      const details = asText(source.assetDetails);
      const type = asText(source.type)?.toUpperCase() ?? "";
      return {
        slot: index === 0 ? "primary" : "secondary",
        type: cardIdIn(details) || !SOURCE_TYPES.includes(type) ? "CARD" : (type as SourceType),
        ...(details && { assetDetails: details }),
      };
    });
}

function oneOf<const T extends string>(value: unknown, options: readonly T[]): T | undefined {
  return options.find((option) => option === value);
}

function parseSplit(raw: unknown): SplitConfig {
  const split = asRecords([raw])[0] ?? {};
  const alpha = asNumber(split.alpha);
  return {
    ratio: oneOf(split.ratio, ["50/50", "60/40", "70/30"]),
    orientation: oneOf(split.orientation, ["horizontal", "vertical"]),
    primary: oneOf(split.primary, ["left", "right", "top", "bottom"]),
    position: oneOf(split.position, ["top-left", "top-right"]),
    size: oneOf(split.size, ["small", "medium", "large"]),
    alpha: alpha === undefined ? undefined : Math.min(0.8, Math.max(0.1, alpha)),
    badge: asText(split.badge)?.slice(0, 12),
  };
}

/**
 * Only layouts that work on a phone get through. A split view needs two pictures, and there may be
 * one per reel; everything else that is unknown or incomplete becomes a full-frame scene.
 */
function layoutOf(wanted: unknown, sources: SceneSource[], splitUsed: boolean): Composition {
  const composition = asText(wanted)?.toUpperCase() ?? "SOLO";
  if (!COMPOSITIONS.includes(composition) || sources.length < 2) return "SOLO";
  if (composition === "SPLIT-VIEW" && (splitUsed || sources.some((source) => source.type === "CARD"))) return "SOLO";
  return composition as Composition;
}

export function parseScenes(answer: string): Scene[] {
  const scenes: Scene[] = [];
  const entries = asRecords(extractJson(answer, "array")).slice(0, MAX_SCENES);
  entries.forEach((entry, index) => {
    const parsed = parseSources(entry.sources);
    const sources: SceneSource[] = parsed.length > 0 ? parsed : [{ slot: "primary", type: "CARD" }];
    const composition = layoutOf(entry.composition, sources, scenes.some((scene) => scene.composition === "SPLIT-VIEW"));
    const transition = asText(entry.transition)?.toLowerCase();
    const spoken = asText(entry.audioSync);
    const limit = index === 0 ? SPOKEN_WORDS.hook : index === entries.length - 1 ? SPOKEN_WORDS.cta : SPOKEN_WORDS.body;
    scenes.push({
      scene: index + 1,
      durationMs: Math.min(10_000, Math.max(2500, asNumber(entry.durationMs) ?? 4500)),
      description: asText(entry.description),
      composition,
      sources: composition === "SOLO" ? sources.slice(0, 1) : sources,
      ...(composition !== "SOLO" && { splitConfig: parseSplit(entry.splitConfig) }),
      textOverlay: asText(entry.textOverlay),
      transition: isTransition(transition) ? transition : "cut",
      ...(spoken && { audioSync: shorten(spoken, limit) }),
    });
  });
  return scenes;
}

export const hookOf = (scenes: Scene[]): number => {
  const first = scenes[0];
  return hookScore((first?.textOverlay ?? first?.audioSync ?? "").replaceAll("|", " "));
};

/** What is monotonous about a storyboard, or null. */
export function monotony(scenes: Scene[]): string | null {
  if (scenes.length < 4) return null;
  const cards = scenes.flatMap((scene) => cardIdIn(scene.sources[0]?.assetDetails) ?? []);
  if (!scenes.some((scene) => scene.sources[0]?.type !== "CARD")) return "no scene shows a photo or a video";
  if (cards.length > new Set(cards).size) return "the same card is used more than once";
  if (new Set(scenes.slice(1).map((scene) => scene.transition)).size < 2) return "every cut looks the same";
  return null;
}

export async function deriveReel(brief: Brief, brand: Brand, deps: DeriveDeps): Promise<{ scenes: Scene[] }> {
  const plan = parsePlan(
    await ask("reel-plan", "You plan short vertical videos.", planPrompt(brief), brand, deps),
    "scenes",
    DEFAULT_PLAN,
  );
  const role = "You write storyboards for short vertical videos.";
  const prompt = scenesPrompt(brief, plan);
  let scenes = parseScenes(await ask("reel-scenes", role, prompt, brand, deps));

  // One more try, with the reason, and only if it can help. The better draft wins.
  const weakHook = hookOf(scenes) < HOOK_READY;
  const reasons = [
    scenes.length === 0 && "the answer was not a JSON array of scenes",
    scenes.length > 0 && weakHook && "scene 1 is too flat: ask a question, name a number or challenge a habit, in 12 words or less",
    monotony(scenes),
  ].filter(Boolean);
  if (reasons.length > 0) {
    log.info("derive", "asking for a second draft", { reasons: reasons.join("; ") });
    const second = parseScenes(
      await ask("reel-scenes", role, `${prompt}\n\nYour last draft had a problem: ${reasons.join("; ")}. Fix it and return the whole array.`, brand, deps),
    );
    const quality = (draft: Scene[]) => (draft.length === 0 ? -1 : hookOf(draft) + (monotony(draft) ? 0 : 25));
    if (quality(second) > quality(scenes)) scenes = second;
  }
  if (scenes.length === 0) throw new Error("the model returned no usable scenes");
  return { scenes };
}
