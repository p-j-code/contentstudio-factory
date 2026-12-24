// The gate before rendering. It looks for things that would publish something broken or that the
// poster would refuse. Whether a post is any good is for a person to say.
import { envFlag } from "../config.ts";
import { hookOf } from "../derive/reel.ts";
import { cardsOf, scenesOf, type Format, type Piece, type Platform, type QaResult, type CaptionKey } from "../types.ts";

const MAX_CARDS = 10;
const MIN_HOOK_SCORE = 50;

const CAPTIONS_FOR: Record<Platform, CaptionKey[]> = {
  ig: ["instagram"],
  fb: ["facebook"],
  linkedin: ["linkedin"],
  youtube: ["youtube_title", "youtube_description"],
};
const DEFAULT_PLATFORMS: Record<Format, Platform[]> = {
  REEL: ["ig", "fb", "linkedin", "youtube"],
  CAROUSEL: ["ig", "fb", "linkedin"],
  STORY: ["ig", "fb"],
};

function contentIssues(piece: Piece): string[] {
  if (piece.format === "CAROUSEL") {
    const cards = cardsOf(piece.content);
    if (cards.length < 2) return ["a carousel needs at least two cards"];
    return [
      ...(cards.length > MAX_CARDS ? [`${cards.length} cards, the limit is ${MAX_CARDS}`] : []),
      ...cards.flatMap((card, index) => [
        ...(card.headline?.trim() ? [] : [`card ${index + 1} has no headline`]),
        ...(card.layout.startsWith("image-") && !card.imagePath ? [`card ${index + 1} has no picture`] : []),
      ]),
    ];
  }
  const scenes = scenesOf(piece.content);
  if (scenes.length === 0) return ["there are no scenes"];
  return scenes.flatMap((scene, index) => {
    const name = `scene ${index + 1}`;
    if (scene.sources.length === 0) return [`${name} shows nothing`];
    const empty = scene.sources.some((source) => !source.cardId && !source.imagePath && !source.videoPath);
    const cardWithoutText = scene.sources.some((source) => source.cardId) && !scene.textOverlay?.trim();
    return [...(empty ? [`${name} has a source without a file or a card`] : []), ...(cardWithoutText ? [`${name} is a card without text`] : [])];
  });
}

function captionIssues(piece: Piece): string[] {
  const written = new Set(piece.captions?.perPlatform.filter((caption) => caption.text.trim()).map((caption) => caption.platform));
  return (piece.publish?.platforms ?? DEFAULT_PLATFORMS[piece.format])
    .flatMap((platform) => CAPTIONS_FOR[platform])
    .filter((key) => !written.has(key))
    .map((key) => `no caption for ${key}`);
}

export function checkPiece(piece: Piece): QaResult {
  const issues = [...contentIssues(piece), ...captionIssues(piece)];
  const warnings: string[] = [];
  const score = piece.format === "REEL" ? hookOf(scenesOf(piece.content)) : 100;
  if (score < MIN_HOOK_SCORE) {
    const message = `the opening is weak (${score} of 100)`;
    // The score is a rule of thumb, so by default it does not throw away a finished piece. Someone
    // who publishes without looking can choose to be strict.
    if (piece.autonomy === "SILENT" && envFlag("FACTORY_HOOK_GATE_BLOCKING", false)) issues.push(message);
    else warnings.push(message);
  }
  return { pass: issues.length === 0, issues, warnings };
}
