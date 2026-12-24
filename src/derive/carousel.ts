// Writes the cards of a carousel.
import { asRecords, asText, extractJson } from "../ai/json.ts";
import { panelRows } from "../render/slides.ts";
import { CARD_LAYOUTS, type Brand, type Brief, type Card } from "../types.ts";
import { ask, describeBrief, parsePlan, type DeriveDeps, type PlanStep } from "./ask.ts";

/** The most that Instagram and the poster accept. */
const MAX_CARDS = 10;

const DEFAULT_PLAN: PlanStep[] = [
  { role: "hook", intent: "open with a bold claim or a question" },
  { role: "insight", intent: "the first point" },
  { role: "insight", intent: "the second point" },
  { role: "insight", intent: "the third point" },
  { role: "cta", intent: "ask for one thing" },
];

const planPrompt = (brief: Brief) => `Plan a carousel of 4 to 7 cards. Only the outline, no final text yet.

${describeBrief(brief)}

The first card is the hook, the last one the call to action, and each card in between makes one point.
Return only JSON: {"slots": [{"role": "hook", "intent": "..."}]}`;

const cardsPrompt = (brief: Brief, plan: PlanStep[]) => `Write the cards for this carousel.

${describeBrief(brief)}
Plan: ${JSON.stringify(plan)}

Layouts, and what "body" holds:
- centered: one or two sentences
- image-top, image-bg: one or two sentences. Add "imageQuery", a concrete search phrase for the photo
- full-quote: the source. The quote is the headline and must be given in the topic
- stat-hero: a short explanation. The headline starts with the number
- list-numbered: one item per line
- before-after: exactly two lines, "Name: result"
- data-panel: 2 to 5 rows, "VALUE:LABEL|VALUE:LABEL"

Rules:
- Headlines have at most 10 words. Do not number them, the page number is added later.
- Use data-panel and stat-hero only with numbers that the topic gives you. Never make one up.
- altText describes the card for people who cannot see it.

Return only a JSON array: [{"layout": "centered", "headline": "...", "body": "...", "altText": "..."}]`;

/** Models like to fill a chart with "1:Setup|1:Result". Bars without real numbers become a list. */
function withoutFakeData(card: Card): Card {
  if (card.layout !== "data-panel") return card;
  const rows = panelRows(card.body);
  const numbers = rows.filter((row) => /\d/.test(row.value));
  if (numbers.length >= 2 && numbers.length === rows.length && new Set(rows.map((row) => row.amount)).size > 1) return card;
  const items = (card.body ?? "").split(/[|\n]/).map((row) => row.slice(row.indexOf(":") + 1).trim());
  return { ...card, layout: "list-numbered", body: items.filter(Boolean).join("\n") };
}

export function parseCards(answer: string): Card[] {
  const cards = asRecords(extractJson(answer, "array")).flatMap((entry): Card[] => {
    // "1. " or "2) " in front of a headline would compete with the page number. "1.5% fee" stays.
    const headline = asText(entry.headline)?.replace(/^\d{1,2}[.)]\s+/, "");
    if (!headline) return [];
    const layout = CARD_LAYOUTS.find((name) => name === entry.layout) ?? "centered";
    const card = { layout, headline, body: asText(entry.body), altText: asText(entry.altText), imageQuery: asText(entry.imageQuery) };
    const sides = (card.body ?? "").split("\n").filter((line) => line.trim()).length;
    return [withoutFakeData(layout === "before-after" && sides !== 2 ? { ...card, layout: "centered" } : card)];
  });
  if (cards.length <= MAX_CARDS) return cards;
  // Shorten the middle, so that the call to action survives.
  return [...cards.slice(0, MAX_CARDS - 1), cards.at(-1)!];
}

export async function deriveCarousel(brief: Brief, brand: Brand, deps: DeriveDeps): Promise<{ cards: Card[] }> {
  const plan = parsePlan(await ask("carousel-plan", "You plan carousels for social media.", planPrompt(brief), brand, deps), "slots", DEFAULT_PLAN);
  const cards = parseCards(await ask("carousel-cards", "You write carousels for social media.", cardsPrompt(brief, plan), brand, deps));
  if (cards.length < 2) throw new Error("the model returned fewer than two usable cards");
  return { cards };
}
