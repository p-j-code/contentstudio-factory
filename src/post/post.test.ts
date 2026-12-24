import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { runProgram } from "../process.ts";
import { piece, tempDir } from "../testing.ts";
import { buildFolder, buildMetadata, captionFiles, fitImage, folderName } from "./folder.ts";
import { handOver } from "./handOver.ts";

async function picture(width: number, height: number): Promise<string> {
  const file = path.join(tempDir(), "card.png");
  await sharp({ create: { width, height, channels: 3, background: "#e9a35b" } }).png().toFile(file);
  return file;
}

test("the folder name can always be split again", () => {
  assert.equal(folderName("acme", "2026-01-15-bread-storage"), "acme__2026-01-15-bread-storage");
  for (const [brand, id] of [["ac__me", "x"], ["acme", "a__b"], ["acme", "../x"], ["acme", ""], ["Acme", "x"]] as const) {
    assert.throws(() => folderName(brand, id), `${brand} ${id}`);
  }
});

test("the metadata has the fields of the contract and no empty ones", () => {
  assert.deepEqual(buildMetadata(piece()), {
    id: "2026-01-15-bread-storage",
    content_id: "2026-01-15-bread-storage",
    title: "Where to keep bread",
    format: "REEL",
    createdAt: "2026-01-15T04:00:00.000Z",
    pillar: "education",
    cta_token: "bread_storage_01",
  });
});

test("a target and a time are passed on, and only unattended pieces skip the approval", () => {
  const metadata = buildMetadata(piece({ autonomy: "SILENT", postAt: "2026-01-16T03:30:00.000Z", publish: { platforms: ["ig"], accountRef: "acme-main" } }));
  assert.equal(metadata.auto_post_policy, "auto");
  assert.equal(metadata.post_at, "2026-01-16T03:30:00.000Z");
  assert.equal(metadata.account_key, "acme-main");
  assert.deepEqual(metadata.target_platforms, ["ig"]);
  assert.equal(buildMetadata(piece()).auto_post_policy, undefined);
});

test("every caption carries the reference, except the short title", () => {
  const files = captionFiles(piece());
  for (const [name, text] of Object.entries(files)) {
    assert.equal(/(^|\n)ref:bread_storage_01(\n|$)/.test(text), name !== "youtube_title.txt", name);
  }
  assert.equal(files["instagram.txt"], "Weigh the flour.\n\nref:bread_storage_01\n\n#bread #punebakers");
});

test("a piece without a caption is not handed over", () => {
  assert.throws(() => captionFiles(piece({ captions: undefined })), /no Instagram caption/);
});

test("pictures are padded until the platforms accept them", async () => {
  const ratio = async (file: string) => { const { width, height } = await sharp(file).metadata(); return width / height; };
  const tall = await picture(1080, 1920);
  assert.equal(await fitImage(tall), true);
  assert.ok((await ratio(tall)) >= 0.8);
  const wide = await picture(3000, 1000);
  await fitImage(wide);
  assert.ok((await ratio(wide)) <= 1.91);
  const small = await picture(100, 100);
  await fitImage(small);
  assert.equal((await sharp(small).metadata()).width, 320);
  assert.equal(await fitImage(await picture(1080, 1350)), false);
});

test("a carousel arrives as one complete archive", async () => {
  const [dir, contentRoot] = [tempDir(), tempDir()];
  const outputs = [await picture(1080, 1350), await picture(1080, 1350)].map((file) => ({ kind: "card" as const, file }));
  const carousel = piece({ format: "CAROUSEL", outputs });
  // Left over from an earlier attempt.
  const folder = path.join(dir, "acme__2026-01-15-bread-storage");
  mkdirSync(folder);
  writeFileSync(path.join(folder, "card_9.png"), "old");

  assert.equal(await buildFolder(carousel, dir), folder);
  assert.deepEqual(readdirSync(folder).sort(), ["_metadata.json", "captions", "card_1.png", "card_2.png"]);
  assert.deepEqual(JSON.parse(readFileSync(path.join(folder, "_metadata.json"), "utf8")).media, { images: ["card_1.png", "card_2.png"] });

  const zip = await handOver(folder, contentRoot);
  await handOver(folder, contentRoot);
  assert.equal(zip, path.join(contentRoot, "PENDING", "acme__2026-01-15-bread-storage.zip"));
  assert.deepEqual(readdirSync(contentRoot), ["PENDING"], "nothing unfinished is left behind");
  const { stdout } = await runProgram("unzip", ["-Z1", zip]);
  assert.ok(stdout.includes("acme__2026-01-15-bread-storage/captions/instagram.txt"));
});

test("a reel without its video is refused", async () => {
  await assert.rejects(buildFolder(piece(), tempDir()), /no video/);
});
