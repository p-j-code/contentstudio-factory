// The only door to a language model. In mock mode it answers from fixtures; in live mode it asks
// Anthropic first and falls back to Groq and Gemini.
import { env, providerMode } from "../config.ts";
import { mockAnswer } from "./mock.ts";
import { assertOk, entryFor, firstWorking, type ChainDeps, type ChainEntry } from "./providerChain.ts";

/** What the call is for. Fixtures are chosen by it and usage is recorded under it. */
export type PromptTask =
  | "reel-plan"
  | "reel-scenes"
  | "carousel-plan"
  | "carousel-cards"
  | "story-plan"
  | "story-scenes"
  | "captions"
  | "ideas";

export interface PromptInput {
  task: PromptTask;
  system: string;
  prompt: string;
}
export interface PromptAnswer {
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}
export type RunPrompt = (input: PromptInput) => Promise<PromptAnswer>;

export class NoTextProviderError extends Error {
  override name = "NoTextProviderError";
}

const MAX_TOKENS = 8000;
const TIMEOUT_MS = 120_000;

type Fetch = typeof fetch;
const post = (fetchFn: Fetch, url: string, headers: Record<string, string>, body: unknown) =>
  fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

function answer(provider: string, model: string, text: string | undefined, input = 0, output = 0): PromptAnswer {
  if (!text?.trim()) throw new Error(`${provider} returned no text`);
  return { text, provider, model, inputTokens: input, outputTokens: output };
}

async function askAnthropic({ system, prompt }: PromptInput, key: string, fetchFn: Fetch): Promise<PromptAnswer> {
  const model = env("ANTHROPIC_MODEL") ?? "claude-sonnet-5-6";
  const res = await post(
    fetchFn,
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": key, "anthropic-version": "2023-06-01" },
    { model, max_tokens: MAX_TOKENS, system, messages: [{ role: "user", content: prompt }] },
  );
  await assertOk(res, "anthropic");
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const text = data.content?.filter((block) => block.type === "text").map((block) => block.text).join("");
  return answer("anthropic", model, text, data.usage?.input_tokens, data.usage?.output_tokens);
}

async function askGroq({ system, prompt }: PromptInput, key: string, fetchFn: Fetch): Promise<PromptAnswer> {
  const model = env("GROQ_MODEL") ?? "llama-3.3-70b-versatile";
  const res = await post(
    fetchFn,
    "https://api.groq.com/openai/v1/chat/completions",
    { authorization: `Bearer ${key}` },
    {
      model,
      max_tokens: MAX_TOKENS,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    },
  );
  await assertOk(res, "groq");
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = data.choices?.[0]?.message?.content;
  return answer("groq", model, text, data.usage?.prompt_tokens, data.usage?.completion_tokens);
}

async function askGemini({ system, prompt }: PromptInput, key: string, fetchFn: Fetch): Promise<PromptAnswer> {
  const model = env("GEMINI_MODEL") ?? "gemini-2.5-flash";
  const res = await post(
    fetchFn,
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { "x-goog-api-key": key },
    { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: prompt }] }] },
  );
  await assertOk(res, "gemini");
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
  return answer("gemini", model, text, data.usageMetadata?.promptTokenCount, data.usageMetadata?.candidatesTokenCount);
}

export async function runPrompt(
  input: PromptInput,
  deps: ChainDeps & { fetch?: Fetch } = {},
): Promise<PromptAnswer> {
  if (providerMode() === "mock") {
    return { text: mockAnswer(input), provider: "mock", model: "fixtures", inputTokens: 0, outputTokens: 0 };
  }
  const fetchFn = deps.fetch ?? fetch;
  const entries: ChainEntry<PromptAnswer>[] = [
    ...entryFor("text", "anthropic", "ANTHROPIC_API_KEY", (key) => askAnthropic(input, key, fetchFn)),
    ...entryFor("text", "groq", "GROQ_API_KEY", (key) => askGroq(input, key, fetchFn)),
    ...entryFor("text", "gemini", "GOOGLE_AI_API_KEY", (key) => askGemini(input, key, fetchFn)),
  ];
  if (entries.length === 0) {
    throw new NoTextProviderError(
      "AI_PROVIDER_MODE is live but no key is set (ANTHROPIC_API_KEY, GROQ_API_KEY or GOOGLE_AI_API_KEY)",
    );
  }
  const result = await firstWorking(entries, deps);
  if (!result) throw new NoTextProviderError("no text provider answered");
  return result.value;
}
