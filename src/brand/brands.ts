// Brands are JSON files in config/brands. Everything that makes a post look and sound like a brand
// comes from there, so the code never mentions one.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { config } from "../config.ts";
import { PLATFORMS, type Brand, type Format, type Platform, type PublishTarget } from "../types.ts";

/** Lower-case letters, digits and hyphens: the id is part of the folder name that the poster reads. */
export const BRAND_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a colour such as #14323A");
const optionalText = z.string().trim().min(1).optional();

const brandSchema = z.strictObject({
  id: z.string().max(40).regex(BRAND_ID, "must be lower-case letters, digits and hyphens"),
  name: z.string().trim().min(1),
  industry: optionalText,
  language: z.enum(["en", "hi", "hinglish"]).default("en"),
  persona: z
    .strictObject({
      description: optionalText,
      audience: optionalText,
      positioning: optionalText,
      ctaGuidance: optionalText,
    })
    .default({}),
  pillars: z.array(z.string().trim().min(1)).min(1),
  hashtags: z.array(z.string().regex(/^#\S+$/)).default([]),
  theme: z.strictObject({
    primary: colour,
    accent: colour,
    ink: colour,
    paper: colour,
    fontHead: z.enum(["Inter", "Anton"]).default("Inter"),
    fontBody: z.enum(["Inter", "Anton"]).default("Inter"),
    fontCaption: z.enum(["Inter", "Anton"]).default("Anton"),
    captionStyle: z.enum(["bold", "pill", "minimal"]).default("bold"),
    imageHint: optionalText,
  }),
  branding: z.strictObject({ header: optionalText, footer: optionalText }).default({}),
  voice: z.strictObject({
    voiceId: z.string().min(1),
    byLanguage: z.strictObject({ en: optionalText, hi: optionalText }).optional(),
  }),
  music: optionalText,
  publish: z
    .strictObject({
      platforms: z.array(z.enum(PLATFORMS)).min(1),
      accountRef: z.string().max(64).regex(BRAND_ID, "must be lower-case letters, digits and hyphens").optional(),
    })
    .optional(),
});

export class UnknownBrandError extends Error {
  override name = "UnknownBrandError";
}

export function parseBrand(input: unknown, source = "brand"): Brand {
  const result = brandSchema.safeParse(input);
  if (!result.success) throw new Error(`${source} is not a valid brand:\n${z.prettifyError(result.error)}`);
  return result.data;
}

export function listBrands(dir = config.brandsDir()): Brand[] {
  const files = readdirSync(dir).filter((file) => file.endsWith(".json")).sort();
  return files.map((file) => {
    const brand = parseBrand(JSON.parse(readFileSync(path.join(dir, file), "utf8")), file);
    if (`${brand.id}.json` !== file) throw new Error(`${file} must have the same name as its id "${brand.id}"`);
    return brand;
  });
}

export function getBrand(id: string = config.defaultBrandId()): Brand {
  const brand = listBrands().find((candidate) => candidate.id === id);
  if (!brand) throw new UnknownBrandError(`unknown brand "${id}"`);
  return brand;
}

/** Where each format can go. The poster refuses anything else. */
const PLATFORMS_BY_FORMAT: Record<Format, readonly Platform[]> = {
  REEL: ["ig", "fb", "linkedin", "youtube"],
  CAROUSEL: ["ig", "fb", "linkedin"],
  STORY: ["ig", "fb"],
};

/** The brand's publishing target for a format, or undefined to let the poster decide. */
export function publishTargetFor(brand: Brand, format: Format): PublishTarget | undefined {
  if (!brand.publish) return undefined;
  const platforms = brand.publish.platforms.filter((platform) => PLATFORMS_BY_FORMAT[format].includes(platform));
  if (platforms.length === 0) {
    throw new Error(`brand "${brand.id}" has no platform that accepts a ${format}`);
  }
  return { ...brand.publish, platforms };
}
