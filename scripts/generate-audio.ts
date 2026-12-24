// Makes the music beds and sound effects in assets/audio from scratch: plain sine waves and noise,
// no samples. That way everything in the folder can be published without asking anyone.
// Run it with `npm run assets:audio`; it needs ffmpeg.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PROJECT_ROOT } from "../src/config.ts";
import { runProgram } from "../src/process.ts";

const RATE = 44_100;
const OUT = path.join(PROJECT_ROOT, "assets/audio");

/** Noise that is the same on every run. */
function createNoise(seed = 1): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) & 0x7fffffff;
    return (state / 0x7fffffff) * 2 - 1;
  };
}

const sine = (frequency: number, t: number) => Math.sin(2 * Math.PI * frequency * t);
/** A soft tone with two overtones, closer to an electric piano than to a beep. */
const tone = (frequency: number, t: number) =>
  sine(frequency, t) * 0.7 + sine(frequency * 2, t) * 0.2 + sine(frequency * 3, t) * 0.07;
/** Quick start, then fading by `rate` per second. */
const pluck = (t: number, rate: number) => (t < 0 ? 0 : Math.min(1, t / 0.008) * Math.exp(-t * rate));
const note = (semitonesFromA4: number) => 440 * 2 ** (semitonesFromA4 / 12);

function render(seconds: number, sample: (t: number) => number): Float64Array {
  const samples = new Float64Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i++) samples[i] = sample(i / RATE);
  return samples;
}

/** Eight bars of four beats: chords, a bass note per bar, a plucked line and a light beat. */
function bed(bpm: number, chords: number[][], options: { drums: number; brightness: number }): Float64Array {
  const beat = 60 / bpm;
  const bar = beat * 4;
  const bars = chords.length * 2;
  const noise = createNoise(7);
  return render(bars * bar, (t) => {
    const barIndex = Math.floor(t / bar) % bars;
    const inBar = t % bar;
    const chord = chords[barIndex % chords.length]!;
    // Every sound has faded by the end of its bar, so the loop has no audible seam.
    const swell = Math.min(1, inBar / 0.4) * Math.min(1, (bar - inBar) / 0.5);
    let value = 0;
    for (const step of chord) value += tone(note(step - 12), inBar) * 0.07 * swell;
    value += sine(note(chord[0]! - 24), inBar) * 0.22 * pluck(inBar, 1.1);
    const eighth = beat / 2;
    const step = Math.floor(inBar / eighth);
    value += tone(note(chord[(step * 2 + barIndex) % chord.length]!), inBar % eighth) * 0.09 * options.brightness * pluck(inBar % eighth, 9);
    const inBeat = inBar % beat;
    const beatIndex = Math.floor(inBar / beat);
    if (beatIndex % 2 === 0) value += Math.sin(2 * Math.PI * (48 * inBeat + 5 * (1 - Math.exp(-inBeat * 28)))) * 0.5 * options.drums * pluck(inBeat, 11);
    value += noise() * 0.05 * options.drums * pluck(inBar % eighth, 60);
    return value;
  });
}

const noise = createNoise(3);
const FILES: Record<string, Float64Array> = {
  // A minor 7, F major 7, C major 7, G 6. Calm, for explanations.
  "bed-warm": bed(84, [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 7]], { drums: 0.7, brightness: 0.7 }),
  // C, G, A minor, F. Livelier, for launches and offers.
  "bed-bright": bed(108, [[3, 7, 10, 15], [-2, 2, 5, 10], [0, 3, 7, 12], [-4, 0, 3, 8]], { drums: 1, brightness: 1.2 }),
  impact: render(0.45, (t) => sine(62 - 30 * t, t) * pluck(t, 9) + noise() * 0.35 * pluck(t, 40)),
  click: render(0.06, (t) => sine(1900, t) * 0.5 * pluck(t, 90) + noise() * 0.2 * pluck(t, 160)),
  pop: render(0.14, (t) => Math.sin(2 * Math.PI * (420 * t + 900 * t * t)) * 0.8 * pluck(t, 26)),
  chime: render(0.9, (t) => (sine(1046, t) + sine(1568, t) * 0.6 + sine(2093, t) * 0.3) * 0.4 * pluck(t, 5)),
};

/** Wind sounds are noise through a filter that opens and closes. */
function whoosh(seconds: number, peak: number): Float64Array {
  const wind = createNoise(11);
  let low = 0;
  return render(seconds, (t) => {
    const envelope = Math.sin(Math.PI * Math.min(1, t / seconds)) ** 2;
    low += (0.02 + peak * envelope) * (wind() - low);
    return low * envelope * 1.6;
  });
}
FILES.whoosh = whoosh(0.5, 0.22);
FILES.swipe = whoosh(0.28, 0.4);

function toWav(samples: Float64Array): Buffer {
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 1e-9);
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((value, index) => data.writeInt16LE(Math.round((value / peak) * 0.8 * 32767), 44 + index * 2));
  return data;
}

mkdirSync(OUT, { recursive: true });
for (const [name, samples] of Object.entries(FILES)) {
  const wav = path.join(OUT, `${name}.wav`);
  writeFileSync(wav, toWav(samples));
  await runProgram("ffmpeg", ["-y", "-i", wav, "-c:a", "libmp3lame", "-b:a", "96k", "-map_metadata", "-1", path.join(OUT, `${name}.mp3`)]);
  rmSync(wav);
  console.log(`${name}.mp3  ${(samples.length / RATE).toFixed(2)} s`);
}
