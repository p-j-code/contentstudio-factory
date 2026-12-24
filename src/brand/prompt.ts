// The part of every prompt that describes the brand.
import { env } from "../config.ts";
import type { Brand, ContentLanguage } from "../types.ts";

const LANGUAGE_RULES: Record<ContentLanguage, string> = {
  en: "Write all copy in clear, natural English, whatever language the topic is in.",
  hi: "Write all copy in natural Hindi, in Devanagari script. Keep English only for names, units and technical terms.",
  hinglish:
    "Write all copy in Hinglish: a natural mix of Hindi and English, in Latin script, the way people speak. Never a stiff translation.",
};

export function contentLanguage(brand: Brand): ContentLanguage {
  const override = env("CONTENT_LANGUAGE");
  return override && override in LANGUAGE_RULES ? (override as ContentLanguage) : brand.language;
}

export function brandContext(brand: Brand): string {
  const { description, audience, positioning, ctaGuidance } = brand.persona;
  return [
    `Brand: ${brand.name}${description ? `, ${description}` : ""}.`,
    brand.industry && `Industry: ${brand.industry}.`,
    audience && `Audience: ${audience}.`,
    positioning && `Positioning: ${positioning}`,
    ctaGuidance && `Call to action: ${ctaGuidance}`,
    // Without this rule the model follows the language of the topic.
    `Language: ${LANGUAGE_RULES[contentLanguage(brand)]}`,
    "Colours and fonts are fixed by the brand. Do not mention them.",
    "Never invent prices, statistics, customers or offers. Stay with what the topic and the brand give you.",
  ]
    .filter(Boolean)
    .join("\n");
}
