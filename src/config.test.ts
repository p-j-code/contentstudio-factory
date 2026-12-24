import assert from "node:assert/strict";
import { test } from "node:test";
import { config, env, envFlag, envNumber, providerMode } from "./config.ts";
import { withEnv } from "./testing.ts";

test("an empty variable counts as not set", (t) => {
  withEnv(t, { FACTORY_TEST: "  ", OUTPUT_ROOT: "" });
  assert.equal(env("FACTORY_TEST"), undefined);
  assert.match(config.outputRoot(), /output$/);
});

test("numbers are kept inside their limits and nonsense becomes the default", (t) => {
  withEnv(t, { FACTORY_TEST: "99" });
  assert.equal(envNumber("FACTORY_TEST", 3, 1, 10), 10);
  withEnv(t, { FACTORY_TEST: "many" });
  assert.equal(envNumber("FACTORY_TEST", 3, 1, 10), 3);
});

test("flags accept the usual words for no", (t) => {
  for (const value of ["0", "false", "No", "OFF"]) {
    withEnv(t, { FACTORY_TEST: value });
    assert.equal(envFlag("FACTORY_TEST", true), false);
  }
});

test("nothing is called for real unless the mode is exactly live", (t) => {
  for (const [value, mode] of [[undefined, "mock"], ["", "mock"], ["yes", "mock"], ["LIVE", "live"]] as const) {
    withEnv(t, { AI_PROVIDER_MODE: value });
    assert.equal(providerMode(), mode);
  }
});
