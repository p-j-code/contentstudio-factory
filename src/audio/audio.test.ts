import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { acme, scene, tempDir, withEnv } from "../testing.ts";
import type { VoiceTrack } from "../types.ts";
import { planAudio } from "./audioMix.ts";
import { BEDS, bedFor, soundEffects } from "./music.ts";
import { assertEnoughVoice, mp3From, SilentAudioError, synthesizeVoice, voiceFor } from "./speech.ts";
import { beatMs, fitScenesToVoice, musicTrim, wordTimings } from "./timing.ts";

const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(16)]);
const spoken = (count: number) =>
  Array.from({ length: count }, (_, index) => scene({ scene: index + 1, audioSync: "Weigh the flour before you bake", transition: index % 2 ? "slide" : "whip" }));
const track = (...durations: number[]): VoiceTrack => ({
  provider: "mock",
  voiceId: "v",
  clips: durations.map((durationMs, index) => ({ index, file: `${index}.mp3`, durationMs })),
});

test("word timings cover the whole line without gaps", () => {
  const words = wordTimings("Weigh the flour, always", 3000);
  assert.equal(words[0]!.startMs, 0);
  assert.equal(words.at(-1)!.endMs, 3000);
  words.slice(1).forEach((word, index) => assert.equal(word.startMs, words[index]!.endMs));
});

test("a scene is never shorter than its voice", () => {
  const fitted = fitScenesToVoice(spoken(3), track(5000, 1000, 4000), { minTotalMs: 0 });
  assert.deepEqual(fitted.map((entry) => entry.durationMs), [5250, 3200, 4250]);
  assert.equal(fitted[0]!.captionWords!.length, 6);
});

test("a short reel holds its last scene, but not for ever", () => {
  const fitted = fitScenesToVoice(spoken(2), track(3000, 3000));
  assert.equal(fitted[1]!.durationMs, 3250 + 3500);
});

test("cuts land on the beat and the voice stays inside its scene", () => {
  const durations = [2900, 4100, 3700, 5200, 4600];
  const { scenes, mix } = planAudio(spoken(5), track(...durations), acme());
  const grid = beatMs(BEDS.warm!.bpm) * 2;
  let end = 0;
  scenes.forEach((entry, index) => {
    end += entry.durationMs!;
    const beats = (end + mix.music!.trimMs) / grid;
    assert.ok(Math.abs(beats - Math.round(beats)) < 0.01 || entry.durationMs! >= durations[index]!, `cut ${index + 1}`);
    assert.ok(mix.voice[index]!.offsetMs + durations[index]! <= end);
  });
  assert.equal(mix.totalMs, end);
});

test("the music starts so that a bar begins where the hook lands", () => {
  const bar = beatMs(100) * 4;
  assert.equal((musicTrim(450, 100) + 450) % bar, 0);
});

test("there is one sound per cut", () => {
  assert.equal(soundEffects(spoken(4), null).length, 3);
  assert.equal(soundEffects(spoken(4), 450)[0]!.offsetMs, 450);
});

test("every sound that the code names is in the repository", () => {
  const all = [...Object.values(BEDS).map((bed) => bed.file), ...soundEffects(spoken(3), 1).map((effect) => effect.file)];
  for (const file of all) assert.ok(existsSync(file), file);
  assert.throws(() => bedFor("jazz"), /unknown music/);
  assert.equal(bedFor(undefined), undefined);
});

test("Hindi text in Devanagari gets a Hindi voice", () => {
  const voice = { voiceId: "en-voice", byLanguage: { hi: "hi-voice" } };
  assert.equal(voiceFor(voice, "ताज़ी रोटी"), "hi-voice");
  assert.equal(voiceFor(voice, "Fresh bread"), "en-voice");
});

test("an MP3 is found as a file and inside JSON, and nothing else passes for one", () => {
  assert.deepEqual(mp3From(mp3), mp3);
  assert.deepEqual(mp3From(Buffer.from(JSON.stringify({ audio: mp3.toString("base64") }))), mp3);
  assert.equal(mp3From(Buffer.from('{"error":"busy"}')), null);
  assert.equal(mp3From(Buffer.from("<html>")), null);
});

test("a video that would be mostly silent is stopped", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: undefined });
  const scenes = spoken(4);
  let calls = 0;
  const deps = { speak: async () => { if (++calls > 1) throw new Error("503"); }, measure: async () => 2000 };
  const voice = await synthesizeVoice(scenes, acme(), tempDir(), deps);
  assert.equal(voice.clips.length, 1);
  assert.throws(() => assertEnoughVoice(scenes, voice), SilentAudioError);
  assert.doesNotThrow(() => assertEnoughVoice(scenes, track(1, 1)));
  assert.doesNotThrow(() => assertEnoughVoice([scene()], track()));
});

test("live mode sends each line to the speech proxy and stores what comes back", async (t) => {
  withEnv(t, { AI_PROVIDER_MODE: "live", TTS_PROXY_URL: "http://speech.example/" });
  const asked: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    asked.push([url, JSON.parse(String(init.body))]);
    return asked.length === 1 ? new Response(mp3) : new Response("busy", { status: 503 });
  });
  const voice = await synthesizeVoice(spoken(2), acme(), tempDir(), { measure: async () => 2000 });
  assert.deepEqual(asked[0], ["http://speech.example/api/tts-proxy", { text: "Weigh the flour before you bake", voiceId: acme().voice.voiceId }]);
  assert.deepEqual(readFileSync(voice.clips[0]!.file), mp3);
  assert.equal(voice.clips.length, 1, "the line that failed is left out");
});
