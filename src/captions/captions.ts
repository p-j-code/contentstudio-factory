// Writes one caption per platform in a single call. The limits are enforced here and not only in the
// prompt, because a title that is one character too long is refused by the platform.
import { errorText, log } from "../log.ts";
import { cardsOf, scenesOf, type Brand, type Brief, type CaptionKey, type Captions, type Content, type Format, type PlatformCaption } from "../types.ts";
import { ask, describeBrief, type DeriveDeps } from "../derive/ask.ts";

const KEYS: CaptionKey[] = ["instagram", "facebook", "linkedin", "youtube_title", "youtube_description", "telegram"];
/** Characters, without the `ref:` line that is added at the handoff. */
const LIMITS: Record<CaptionKey, number> = {
  instagram: 1900,
  facebook: 1900,
  linkedin: 2800,
  youtube_title: 60,
  youtube_description: 4500,
  telegram: 200,
};
const MAX_HASHTAGS = 12;
const HASHTAG = /#[\p{L}\p{N}_]+/gu;

/** The words on screen, one line per scene or card. */
export function onScreenText(content: Content): string[] {
  const texts = "cards" in content
    ? cardsOf(content).map((card) => card.headline)
    : scenesOf(content).map((scene) => scene.textOverlay?.split(/\s*(?:\|+|;)\s*/).join(", "));
  return texts.filter((text): text is string => Boolean(text));
}

/** Shorten at a word boundary. */
export function clip(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max - 1);
  const space = cut.search(/\s\S*$/);
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const captionsPrompt = (brief: Brief, format: Format, content: Content, brand: Brand) => `Write the captions for a ${format.toLowerCase()}.

${describeBrief(brief)}
On screen:
${onScreenText(content).map((line) => `- ${line}`).join("\n")}
Hashtags to choose from, plus up to three for the topic: ${brand.hashtags.join(" ")}

- INSTAGRAM: casual. The text has no hashtags; they go on a last line that starts with "HASHTAGS:".
- FACEBOOK: conversational, up to 500 characters.
- LINKEDIN: professional, 80 to 200 words.
- YOUTUBE_TITLE: at most ${LIMITS.youtube_title} characters, no hashtags.
- YOUTUBE_DESCRIPTION: what the viewer learns, in a few sentences.
- TELEGRAM: at most ${LIMITS.telegram} characters.

Answer with exactly these blocks and nothing else:
${KEYS.map((key) => `===${key.toUpperCase()}===\n...`).join("\n")}`;

/** The blocks of an answer. A missing or empty block is simply not in the result. */
export function parseCaptions(answer: string): Partial<Record<CaptionKey, string>> {
  const blocks: Partial<Record<CaptionKey, string>> = {};
  for (const [, name, text] of answer.matchAll(/^===\s*([A-Z_]+)\s*===[ \t]*\n([\s\S]*?)(?=^===|$(?![\s\S]))/gm)) {
    const key = KEYS.find((candidate) => candidate === name!.toLowerCase());
    if (key && text!.trim()) blocks[key] = text!.trim();
  }
  return blocks;
}

/** Applies the limits, and fills a missing platform from the text that is there. */
export function finishCaptions(blocks: Partial<Record<CaptionKey, string>>, brief: Brief, content: Content, brand: Brand): Captions {
  const plain = [`${brief.topic}`, ...onScreenText(content)].join("\n");
  const instagram = blocks.instagram ?? blocks.facebook ?? plain;
  const found = instagram.match(HASHTAG) ?? [];
  const hashtags = [...new Set((found.length > 0 ? found : brand.hashtags).map((tag) => tag.toLowerCase()))].slice(0, MAX_HASHTAGS);
  const body = instagram.replace(/^\s*HASHTAGS:.*$/gim, "").replace(HASHTAG, "").replace(/[ \t]{2,}/g, " ").trim() || brief.topic;

  const texts: Record<CaptionKey, string> = {
    instagram: body,
    facebook: blocks.facebook ?? body,
    linkedin: blocks.linkedin ?? body,
    youtube_title: (blocks.youtube_title ?? brief.topic).split("\n")[0]!.replace(HASHTAG, ""),
    youtube_description: blocks.youtube_description ?? body,
    telegram: blocks.telegram ?? body,
  };
  const perPlatform = KEYS.map((platform): PlatformCaption => {
    const text = clip(texts[platform], LIMITS[platform]);
    return platform === "instagram" ? { platform, text, hashtags } : { platform, text };
  });
  return { text: perPlatform[0]!.text, hashtags, perPlatform };
}

export async function writeCaptions(brief: Brief, format: Format, content: Content, brand: Brand, deps: DeriveDeps): Promise<Captions> {
  let blocks: ReturnType<typeof parseCaptions> = {};
  try {
    const prompt = captionsPrompt(brief, format, content, brand);
    blocks = parseCaptions(await ask("captions", "You write captions for social media.", prompt, brand, deps));
    if (Object.keys(blocks).length === 0) log.warn("captions", "the answer had no usable blocks, using the text on screen");
  } catch (err) {
    // The claims are already written. Losing a finished piece over its caption would be a waste.
    log.warn("captions", "no model answered, using the text on screen", { error: errorText(err) });
  }
  return finishCaptions(blocks, brief, content, brand);
}
