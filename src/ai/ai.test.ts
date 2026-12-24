import assert from "node:assert/strict";
import { test } from "node:test";
import { createHealthStore } from "../state/providerHealth.ts";
import { memoryDb, withEnv } from "../testing.ts";
import { extractJson } from "./json.ts";
import { assertOk, firstWorking, InvalidKeyError, keyId, RateLimitedError, retryAfterMs, type ChainEntry } from "./providerChain.ts";
import { NoTextProviderError, runPrompt } from "./text.ts";

function setup() {
  const db = memoryDb();
  const waits: number[] = [];
  return { waits, deps: { health: createHealthStore(() => db), sleep: async (ms: number) => void waits.push(ms) } };
}
const entry = (provider: string, run: () => Promise<string>): ChainEntry<string> => ({ capability: "text", provider, keyId: provider, run });
const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

test("the next provider answers when the first one fails", async () => {
  const { deps } = setup();
  const result = await firstWorking([entry("a", async () => Promise.reject(new Error("timeout"))), entry("b", async () => "hello")], deps);
  assert.deepEqual(result, { value: "hello", provider: "b" });
});

test("a provider that failed is not asked again until its pause is over", async () => {
  const { deps } = setup();
  let calls = 0;
  const entries = [entry("a", async () => { calls++; throw new Error("500"); }), entry("b", async () => "ok")];
  await firstWorking(entries, deps);
  await firstWorking(entries, deps);
  assert.equal(calls, 1);
});

test("a rejected key is left alone for a day", async () => {
  const { deps } = setup();
  await firstWorking([entry("a", async () => Promise.reject(new InvalidKeyError("401")))], deps);
  const record = deps.health.read("text", "a")!;
  assert.equal(record.reason, "invalid-key");
  assert.ok(record.retryAt! - Date.now() > 23 * 3_600_000);
});

test("when every provider is busy, it waits for the first one to be free again", async () => {
  const { deps, waits } = setup();
  let calls = 0;
  const busyOnce = entry("a", async () => {
    if (++calls === 1) throw new RateLimitedError("429", 25_000);
    return "late but fine";
  });
  assert.equal((await firstWorking([busyOnce], deps))?.value, "late but fine");
  assert.equal(waits.length, 1);
  assert.ok(waits[0]! > 20_000 && waits[0]! <= 25_000);
});

test("it gives up when waiting would take too long", async () => {
  const { deps, waits } = setup();
  const busy = entry("a", async () => Promise.reject(new RateLimitedError("429", 300_000)));
  assert.equal(await firstWorking([busy], deps), null);
  assert.deepEqual(waits, []);
});

test("waiting times are read from both kinds of header", () => {
  assert.equal(retryAfterMs(headers({ "retry-after": "7" })), 7000);
  assert.equal(retryAfterMs(headers({ "x-ratelimit-reset-tokens": "1m20s" })), 80_000);
  assert.equal(retryAfterMs(headers({})), undefined);
});

test("a complaint about the key in a 400 answer counts as a rejected key", async () => {
  await assert.rejects(assertOk(new Response("API key not valid", { status: 400 }), "gemini"), InvalidKeyError);
  await assert.rejects(assertOk(new Response("prompt too long", { status: 400 }), "gemini"), (err) => !(err instanceof InvalidKeyError));
});

test("the name of a key shows only its last four characters", () => {
  assert.equal(keyId("groq", "not-a-real-key-1234"), "groq:…1234");
});

test("JSON is found inside a code fence and a sentence", () => {
  assert.deepEqual(extractJson('Here you go:\n```json\n[{"a": 1}]\n```\nEnjoy!', "array"), [{ a: 1 }]);
  assert.equal(extractJson("no json here", "object"), null);
  assert.equal(extractJson("[1, 2", "array"), null);
});

test("mock mode never touches the network", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: undefined, ANTHROPIC_API_KEY: "set-but-unused" });
  const fetch = (() => assert.fail("called the network")) as unknown as typeof globalThis.fetch;
  const answer = await runPrompt({ task: "ideas", system: "", prompt: "" }, { fetch });
  assert.equal(answer.provider, "mock");
});

test("live mode without a key says which keys it looked for", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: "live", ANTHROPIC_API_KEY: undefined, GROQ_API_KEY: undefined, GOOGLE_AI_API_KEY: undefined });
  await assert.rejects(runPrompt({ task: "ideas", system: "", prompt: "" }), (err: Error) => err instanceof NoTextProviderError && /GROQ_API_KEY/.test(err.message));
});

test("live mode asks Anthropic first, then Groq, and counts tokens", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: "live", ANTHROPIC_API_KEY: "test-key-a", GROQ_API_KEY: "test-key-b", GOOGLE_AI_API_KEY: undefined, GROQ_MODEL: "test-model" });
  const { deps } = setup();
  const asked: string[] = [];
  const fetch = (async (url: string) => {
    asked.push(new URL(url).host);
    if (asked.length === 1) return new Response("overloaded", { status: 500 });
    return Response.json({ choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 12, completion_tokens: 3 } });
  }) as unknown as typeof globalThis.fetch;
  const answer = await runPrompt({ task: "captions", system: "s", prompt: "p" }, { ...deps, fetch });
  assert.deepEqual(asked, ["api.anthropic.com", "api.groq.com"]);
  assert.deepEqual(answer, { text: "hi", provider: "groq", model: "test-model", inputTokens: 12, outputTokens: 3 });
});
