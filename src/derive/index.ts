import type { Brand, Brief, Content, Format } from "../types.ts";
import type { DeriveDeps } from "./ask.ts";
import { deriveCarousel } from "./carousel.ts";
import { deriveReel } from "./reel.ts";
import { deriveStory } from "./story.ts";

const DERIVERS: Record<Format, (brief: Brief, brand: Brand, deps: DeriveDeps) => Promise<Content>> = {
  REEL: deriveReel,
  CAROUSEL: deriveCarousel,
  STORY: deriveStory,
};

/** Write the content of a piece: scenes for a reel or a story, cards for a carousel. */
export function derive(format: Format, brief: Brief, brand: Brand, deps: DeriveDeps): Promise<Content> {
  return DERIVERS[format](brief, brand, deps);
}
