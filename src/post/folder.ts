// Builds the folder that the social poster picks up. The names and fields in this file are the
// contract between the two services, see docs/integration.md.
import { copyFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { BRAND_ID } from "../brand/brands.ts";
import type { CaptionKey, Format, Piece } from "../types.ts";

/** `<brand>__<piece>`. The poster splits it at the first double underscore. */
export function folderName(brandId: string, pieceId: string): string {
  if (!BRAND_ID.test(brandId)) throw new Error(`"${brandId}" cannot be used as a brand in a folder name`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pieceId) || pieceId.includes("__") || pieceId.includes("..")) {
    throw new Error(`"${pieceId}" cannot be used as a folder name`);
  }
  return `${brandId}__${pieceId}`;
}

export interface FolderMetadata {
  id: string;
  /** The outreach agent stores posts under it. */
  content_id: string;
  title: string;
  format: Format;
  createdAt: string;
  pillar?: string;
  cta_token: string;
  /** "auto" lets the poster publish without asking a person first. */
  auto_post_policy?: "auto";
  post_at?: string;
  account_key?: string;
  target_platforms?: string[];
  /** Only for a carousel: the cards in order. */
  media?: { images: string[] };
}

export function buildMetadata(piece: Piece, images: string[] = []): FolderMetadata {
  if (piece.format === "CAROUSEL" && images.length === 0) throw new Error("a carousel without cards cannot be handed over");
  return {
    id: piece.id,
    content_id: piece.contentId,
    title: piece.topic,
    format: piece.format,
    createdAt: piece.createdAt,
    ...(piece.brief.pillar && { pillar: piece.brief.pillar }),
    cta_token: piece.ctaToken,
    ...(piece.autonomy === "SILENT" && { auto_post_policy: "auto" as const }),
    ...(piece.postAt && { post_at: piece.postAt }),
    ...(piece.publish?.accountRef && { account_key: piece.publish.accountRef }),
    ...(piece.publish && { target_platforms: piece.publish.platforms }),
    ...(piece.format === "CAROUSEL" && { media: { images } }),
  };
}

/**
 * The files in captions/. Each one ends with `ref:<cta_token>`, so that a message that quotes the
 * post can be traced back to it. The YouTube title has none: it would use up the 60 characters.
 */
export function captionFiles(piece: Piece): Record<string, string> {
  const caption = (key: CaptionKey) => piece.captions?.perPlatform.find((entry) => entry.platform === key);
  const ref = `ref:${piece.ctaToken}`;
  const instagram = caption("instagram");
  // The poster would accept a caption that is nothing but the reference. People should not see one.
  if (!instagram?.text.trim()) throw new Error("the piece has no Instagram caption");
  const text = (key: CaptionKey) => caption(key)?.text ?? instagram.text;
  return {
    "instagram.txt": [instagram.text, ref, (instagram.hashtags ?? []).join(" ")].filter(Boolean).join("\n\n"),
    "facebook.txt": `${text("facebook")}\n${ref}`,
    "linkedin.txt": `${text("linkedin")}\n${ref}`,
    "youtube_title.txt": text("youtube_title"),
    "youtube_description.txt": `${text("youtube_description")}\n${ref}`,
    "telegram.txt": `${text("telegram")}\n${ref}`,
  };
}

/** What Instagram accepts for a feed picture. The poster checks the same numbers. */
export const IMAGE_LIMITS = { maxBytes: 8 * 1024 * 1024, minSide: 320, minAspect: 0.8, maxAspect: 1.91 };

/** Pads a picture that is too tall, too wide or too small. It is never stretched or cropped. */
export async function fitImage(file: string): Promise<boolean> {
  const { width, height } = await sharp(file).metadata();
  const { maxBytes, minSide, minAspect, maxAspect } = IMAGE_LIMITS;
  const scale = Math.max(1, minSide / Math.min(width, height));
  let [w, h] = [Math.ceil(width * scale), Math.ceil(height * scale)];
  if (w / h < minAspect) w = Math.ceil(h * minAspect);
  if (w / h > maxAspect) h = Math.ceil(w / maxAspect);
  const tooLarge = (await stat(file)).size > maxBytes;
  if (w === width && h === height && !tooLarge) return false;

  const fitted = `${file}.tmp`;
  await sharp(file).resize(w, h, { fit: "contain", background: "#ffffff" }).png({ compressionLevel: 9, palette: tooLarge }).toFile(fitted);
  await rename(fitted, file);
  if ((await stat(file)).size > maxBytes) throw new Error(`${path.basename(file)} is still larger than 8 MB`);
  return true;
}

/** Copies the finished files into `<dir>/<brand>__<id>` and adds captions and metadata. */
export async function buildFolder(piece: Piece, dir: string): Promise<string> {
  const captions = captionFiles(piece);
  const folder = path.join(dir, folderName(piece.brandId, piece.id));
  // Start clean, so that nothing from an earlier attempt is handed over.
  await rm(folder, { recursive: true, force: true });
  await mkdir(path.join(folder, "captions"), { recursive: true });

  const images: string[] = [];
  let hasVideo = false;
  for (const output of piece.outputs) {
    if (output.kind === "card") {
      const name = `card_${images.length + 1}.png`;
      await copyFile(output.file, path.join(folder, name));
      await fitImage(path.join(folder, name));
      images.push(name);
    } else if (output.kind === "thumbnail") {
      await copyFile(output.file, path.join(folder, "thumbnail.png"));
    } else {
      await copyFile(output.file, path.join(folder, "video.mp4"));
      hasVideo = true;
    }
  }
  if (piece.format !== "CAROUSEL" && !hasVideo) throw new Error("the piece has no video");

  for (const [name, text] of Object.entries(captions)) await writeFile(path.join(folder, "captions", name), text);
  await writeFile(path.join(folder, "_metadata.json"), JSON.stringify(buildMetadata(piece, images), null, 2));
  return folder;
}
