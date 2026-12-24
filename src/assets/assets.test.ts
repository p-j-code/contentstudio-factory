import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { acme, scene, tempDir, withEnv } from "../testing.ts";
import type { SourceType } from "../types.ts";
import { bestVideoFile, findAsset } from "./providers.ts";
import { resolveAssets, type ResolveDeps } from "./resolve.ts";

/** Finds only the given kinds and remembers what was asked. */
function finder(...available: SourceType[]) {
  const asked: string[] = [];
  const find: ResolveDeps["find"] = async (kind, phrase) => {
    asked.push(`${kind}: ${phrase}`);
    return available.includes(kind) ? { data: Buffer.from("x"), provider: "test" } : null;
  };
  return { find, asked };
}
const wish = (type: SourceType, assetDetails = "fresh loaf") => ({ scenes: [scene(), scene({ sources: [{ slot: "primary", type, assetDetails }] }), scene()] });
const second = async (type: SourceType, deps: ResolveDeps) => {
  const { content } = await resolveAssets(wish(type), acme(), tempDir(), deps);
  return "scenes" in content ? content.scenes[1]!.sources[0]! : assert.fail();
};

test("missing footage falls back to a photo and then to a card", async () => {
  assert.ok((await second("STOCK-VIDEO", finder("STOCK-VIDEO", "STOCK-IMAGE"))).videoPath);
  assert.ok((await second("STOCK-VIDEO", finder("STOCK-IMAGE"))).imagePath);
  const card = await second("STOCK-VIDEO", finder());
  assert.deepEqual([card.type, card.cardId], ["CARD", "headline"]);
});

test("stock searches get the hint of the brand, image models do not", async () => {
  const { find, asked } = finder();
  await second("STOCK-IMAGE", { find });
  const hint = acme().theme.imageHint!;
  assert.deepEqual(asked, [`STOCK-IMAGE: fresh loaf ${hint}`, "AI-IMAGE: fresh loaf"]);
});

test("two cards never share a scene", async () => {
  const content = { scenes: [scene({ composition: "PIP", sources: [{ slot: "primary", type: "CARD" }, { slot: "secondary", type: "STOCK-VIDEO" }] })] };
  const result = await resolveAssets(content, acme(), tempDir(), finder());
  assert.ok("scenes" in result.content);
  assert.equal(result.content.scenes[0]!.composition, "SOLO");
  assert.equal(result.content.scenes[0]!.sources.length, 1);
});

test("a card without its picture becomes a text card", async () => {
  const cards = [{ layout: "image-bg" as const, headline: "Fresh at eight" }];
  const without = await resolveAssets({ cards }, acme(), tempDir(), finder());
  assert.deepEqual(without.content, { cards: [{ layout: "centered", headline: "Fresh at eight" }] });
  const withPhoto = await resolveAssets({ cards }, acme(), tempDir(), finder("STOCK-IMAGE"));
  assert.ok("cards" in withPhoto.content && existsSync(withPhoto.content.cards[0]!.imagePath!));
});

test("mock mode draws a placeholder and calls nobody", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: undefined, PEXELS_API_KEY: "set-but-unused" });
  t.mock.method(globalThis, "fetch", () => assert.fail("called the network"));
  const { assets } = await resolveAssets(wish("STOCK-IMAGE"), acme(), tempDir());
  assert.equal(assets[1]!.source, "placeholder");
  assert.ok(existsSync(assets[1]!.file!));
});

test("the smallest upright file that fills the frame is chosen", () => {
  const files = [{ width: 2160, height: 3840 }, { width: 1080, height: 1920 }, { width: 540, height: 960 }, { width: 1920, height: 1080 }];
  assert.deepEqual(bestVideoFile(files), files[1]);
  assert.deepEqual(bestVideoFile([files[2]!]), files[2]);
  assert.equal(bestVideoFile([]), undefined);
});

/** Answers search requests with JSON and every other address with a file. */
function web(t: TestContext, search: Record<string, unknown>) {
  const asked: URL[] = [];
  withEnv(t, { AI_PROVIDER_MODE: "live", FACTORY_DB_PATH: ":memory:", PEXELS_API_KEY: "test-key-a", PIXABAY_API_KEY: "test-key-b", GOOGLE_AI_API_KEY: undefined });
  t.mock.method(globalThis, "fetch", async (address: string | URL) => {
    const url = new URL(address);
    asked.push(url);
    const answer = search[url.host];
    return url.host === "files.example" ? new Response("picture") : answer ? Response.json(answer) : new Response("down", { status: 500 });
  });
  return asked;
}

test("live mode takes footage from the first library that has some", async (t) => {
  const asked = web(t, { "api.pexels.com": { videos: [] }, "pixabay.com": { hits: [{ videos: { large: { url: "https://files.example/a.mp4", width: 1080, height: 1920 } } }] } });
  const found = await findAsset("STOCK-VIDEO", "fresh loaf", 0);
  assert.deepEqual([found!.provider, found!.data.toString()], ["pixabay", "picture"]);
  assert.deepEqual(asked.map((url) => url.host), ["api.pexels.com", "pixabay.com", "files.example"]);
  assert.equal(asked[0]!.searchParams.get("query"), "fresh loaf");
  // Pexels works, it only had nothing for this phrase. So it is asked again next time.
  await findAsset("STOCK-VIDEO", "warm oven", 0);
  assert.equal(asked[3]!.host, "api.pexels.com");
});

test("live mode without a result is not an error", async (t) => {
  web(t, {});
  assert.equal(await findAsset("AI-IMAGE", "fresh loaf", 0), null);
});
