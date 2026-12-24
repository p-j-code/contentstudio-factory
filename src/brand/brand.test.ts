import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { acme, tempDir, withEnv } from "../testing.ts";
import { getBrand, listBrands, parseBrand, publishTargetFor, UnknownBrandError } from "./brands.ts";
import { brandContext } from "./prompt.ts";

test("the sample brand is valid", () => {
  assert.equal(getBrand().id, "acme");
  assert.throws(() => getBrand("nobody"), UnknownBrandError);
});

test("a mistake in a brand file names the field", () => {
  const { theme, ...rest } = acme();
  assert.throws(() => parseBrand({ ...rest, theme: { ...theme, primary: "blue" } }, "shop.json"), /shop\.json[\s\S]*theme\.primary/);
  assert.throws(() => parseBrand({ ...rest, theme, colour: "red" }), /colour/);
});

test("ids that would break the folder name are refused", () => {
  for (const id of ["Acme", "acme__x", "acme x", "../acme", ""]) assert.throws(() => parseBrand({ ...acme(), id }), /id/);
});

test("the file name must match the id", () => {
  const dir = tempDir();
  writeFileSync(path.join(dir, "other.json"), JSON.stringify(acme()));
  assert.throws(() => listBrands(dir), /same name as its id/);
});

test("platforms that cannot take a format are left out", () => {
  const brand = { ...acme(), publish: { platforms: ["ig" as const, "youtube" as const], accountRef: "acme-main" } };
  assert.deepEqual(publishTargetFor(brand, "CAROUSEL"), { platforms: ["ig"], accountRef: "acme-main" });
  assert.equal(publishTargetFor(acme(), "REEL"), undefined);
  assert.throws(() => publishTargetFor({ ...acme(), publish: { platforms: ["youtube"] } }, "STORY"), /no platform/);
});

test("every prompt carries the language rule and the ban on invented facts", (t) => {
  withEnv(t, { CONTENT_LANGUAGE: undefined });
  assert.match(brandContext(acme()), /natural English/);
  assert.match(brandContext(acme()), /Never invent prices/);
  withEnv(t, { CONTENT_LANGUAGE: "hinglish" });
  assert.match(brandContext(acme()), /Hinglish/);
});
