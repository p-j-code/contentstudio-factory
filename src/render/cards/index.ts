// The card catalogue. The deriver offers it to the model, and the page draws from it.
import { hookStamp, hookWord } from "./hooks.ts";
import type { CardFunction } from "./kit.ts";
import { chart, chat, checklist, comparison, prosCons, receipt, timeline } from "./lists.ts";
import { bigNumber, caption, headline, offer, quote, verdict } from "./statements.ts";

interface CardEntry {
  draw: CardFunction;
  /** When to use it, for the model. */
  use: string;
  /** How to write the text, for the model. */
  text: string;
  /** The background is light, so whatever lies on top has to be dark. */
  bright?: true;
}

const CATALOGUE = {
  "hook-stamp": { draw: hookStamp, use: "opening: warning, verdict, bold claim", text: "ONE OR TWO WORDS | short line" },
  "hook-word": { draw: hookWord, use: "opening: question or challenge", text: "ONE WORD (8 letters at most) | short line", bright: true },
  headline: { draw: headline, use: "one strong sentence", text: "Headline (6 words at most) | optional line" },
  "big-number": { draw: bigNumber, use: "one number that was given in the topic", text: "NUMBER | what it means" },
  verdict: { draw: verdict, use: "myth or fact", text: "MYTH | the claim", bright: true },
  quote: { draw: quote, use: "a real quote that was given in the topic", text: "Quote — Source", bright: true },
  comparison: { draw: comparison, use: "this against that", text: "Name: result | Name: result" },
  checklist: { draw: checklist, use: "steps or tips", text: "Item ; Item ; Item", bright: true },
  chart: { draw: chart, use: "comparing given numbers", text: "Label | 40 ; Label | 95" },
  timeline: { draw: timeline, use: "steps in time", text: "6 am | Mix ; 8 am | Bake", bright: true },
  "pros-cons": { draw: prosCons, use: "good and bad sides", text: "Good ; Good || Bad ; Bad" },
  receipt: { draw: receipt, use: "where money goes, with given numbers", text: "Label | Value ; Total | Value", bright: true },
  chat: { draw: chat, use: "a short dialogue", text: "Question ; Answer ; Reply" },
  offer: { draw: offer, use: "closing call to action", text: "Problem or benefit ; The ask" },
  caption: { draw: caption, use: "text on a photo or video (chosen automatically)", text: "Headline | optional line" },
} satisfies Record<string, CardEntry>;

export type CardId = keyof typeof CATALOGUE;
export const CARDS: Record<CardId, CardEntry> = CATALOGUE;
export const isCardId = (id: string | undefined): id is CardId => id !== undefined && Object.hasOwn(CARDS, id);

/** The card named in a `card:<id>` instruction. */
export function cardIdIn(details: string | undefined): CardId | undefined {
  const id = /card:([a-z-]+)/i.exec(details ?? "")?.[1]?.toLowerCase();
  return isCardId(id) ? id : undefined;
}

/** The list for the prompt. `caption` is left out because the renderer adds it by itself. */
export function cardMenu(): string {
  return Object.entries(CARDS)
    .filter(([id]) => id !== "caption")
    .map(([id, card]) => `- card:${id} (${card.use}). Text: "${card.text}"`)
    .join("\n");
}

/** Used when a scene names no card, or one that does not exist. */
export function fallbackCard(index: number, sceneCount: number, text = ""): CardId {
  if (index === 0) return "hook-stamp";
  if (index === sceneCount - 1) return "offer";
  if (text.includes("||")) return "pros-cons";
  if (text.includes(";")) return /\|\s*[₹\d]/.test(text) ? "chart" : "checklist";
  return text.includes("|") ? "comparison" : "headline";
}
