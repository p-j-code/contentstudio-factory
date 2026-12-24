// Gives every scene and card something to show. The deriver asks for a card, a photo or footage;
// here the wish becomes a file. A wish that cannot be met falls back step by step: footage, then a
// photo, then a card that is drawn from the scene's own text. A card always works, so no scene is
// ever empty.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { providerMode } from "../config.ts";
import { log } from "../log.ts";
import { cardIdIn, fallbackCard } from "../render/cards/index.ts";
import type { AssetRef, Brand, Card, Content, Scene, SceneSource, SourceType } from "../types.ts";
import { placeholderImage, placeholderVideo } from "./placeholder.ts";
import { findAsset, type FoundAsset } from "./providers.ts";

type Kind = Exclude<SourceType, "CARD">;
export interface ResolveDeps {
  find?: (kind: Kind, phrase: string, seed: number) => Promise<FoundAsset | null>;
}
interface Found {
  kind: Kind;
  source: string;
  file: string;
}

const FALLBACKS: Record<Kind, Kind[]> = {
  "STOCK-VIDEO": ["STOCK-VIDEO", "STOCK-IMAGE"],
  "STOCK-IMAGE": ["STOCK-IMAGE", "AI-IMAGE"],
  "AI-IMAGE": ["AI-IMAGE", "STOCK-IMAGE"],
};

export async function resolveAssets(
  content: Content,
  brand: Brand,
  dir: string,
  deps: ResolveDeps = {},
): Promise<{ content: Content; assets: AssetRef[] }> {
  await mkdir(dir, { recursive: true });
  const assets: AssetRef[] = [];

  async function fetchFile(wanted: Kind, phrase: string, name: string, seed: number): Promise<Found | null> {
    for (const kind of FALLBACKS[wanted]) {
      const file = path.join(dir, `${name}.${kind === "STOCK-VIDEO" ? "mp4" : "jpg"}`);
      if (providerMode() === "mock" && !deps.find) {
        await (kind === "STOCK-VIDEO" ? placeholderVideo : placeholderImage)(phrase, brand.theme, file);
        return { kind, source: "placeholder", file };
      }
      // Stock libraries search better with the trade in the phrase; an image model gets the plain wish.
      const search = kind === "AI-IMAGE" ? phrase : withHint(phrase, brand.theme.imageHint);
      const found = await (deps.find ?? findAsset)(kind, search, seed);
      if (found) {
        await writeFile(file, found.data);
        return { kind, source: found.provider, file };
      }
    }
    return null;
  }

  async function resolveSource(source: SceneSource, scene: Scene, index: number, total: number): Promise<SceneSource> {
    const asCard = (): SceneSource => {
      const cardId = cardIdIn(source.assetDetails) ?? fallbackCard(index, total, scene.textOverlay);
      assets.push({ index: index + 1, kind: "CARD", source: cardId });
      return { slot: source.slot, type: "CARD", assetDetails: source.assetDetails, cardId };
    };
    if (source.type === "CARD") return asCard();
    const phrase = source.assetDetails || scene.description || scene.textOverlay || brand.name;
    const found = await fetchFile(source.type, phrase, `scene_${index + 1}_${source.slot}`, index);
    if (!found) {
      log.warn("assets", `scene ${index + 1}: nothing found, using a card`, { wanted: source.type });
      return asCard();
    }
    assets.push({ index: index + 1, kind: found.kind, source: found.source, file: found.file });
    const file = found.kind === "STOCK-VIDEO" ? { videoPath: found.file } : { imagePath: found.file };
    return { slot: source.slot, type: found.kind, assetDetails: source.assetDetails, ...file };
  }

  async function resolveCard(card: Card, index: number): Promise<Card> {
    if (card.layout !== "image-top" && card.layout !== "image-bg") return card;
    const phrase = card.imageQuery || card.headline || brand.name;
    const found = await fetchFile("STOCK-IMAGE", phrase, `card_${index + 1}`, index);
    if (!found) return { ...card, layout: "centered" };
    assets.push({ index: index + 1, kind: found.kind, source: found.source, file: found.file });
    return { ...card, imagePath: found.file };
  }

  if ("cards" in content) {
    const cards: Card[] = [];
    for (const [index, card] of content.cards.entries()) cards.push(await resolveCard(card, index));
    return { content: { cards }, assets };
  }
  const scenes: Scene[] = [];
  for (const [index, scene] of content.scenes.entries()) {
    const sources: SceneSource[] = [];
    for (const source of scene.sources) sources.push(await resolveSource(source, scene, index, content.scenes.length));
    // Two cards side by side would show the same text twice.
    const twoCards = sources.length > 1 && sources.every((source) => source.type === "CARD");
    scenes.push(twoCards ? { ...scene, composition: "SOLO", splitConfig: undefined, sources: sources.slice(0, 1) } : { ...scene, sources });
  }
  return { content: { scenes }, assets };
}

function withHint(phrase: string, hint: string | undefined): string {
  return !hint || phrase.toLowerCase().includes(hint.toLowerCase()) ? phrase : `${phrase} ${hint}`;
}
