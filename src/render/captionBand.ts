// Burned-in captions, word by word. Only a few words are on screen at a time: a whole sentence would
// wrap to five or six lines and cover a third of the picture.
import type { BrandTheme, CaptionWord } from "../types.ts";

export interface CaptionChunk {
  /** The chunk shows from its first word until the next chunk starts, so the band never blinks. */
  startMs: number;
  endMs: number;
  from: number;
  to: number;
}

const MAX_WORDS = 4;
const MAX_CHARS = 26;
/** Below this a line changes faster than people can read. */
const MIN_CHUNK_MS = 600;
const LINE_HEIGHT = 1.22;
/** The enlarged word may be this much taller than the others. */
const LARGEST = 1.23;

export function chunkCaptionWords(words: CaptionWord[]): CaptionChunk[] {
  const chunks: CaptionChunk[] = [];
  for (let from = 0; from < words.length; ) {
    let to = from;
    let chars = 0;
    while (to < words.length && to - from < MAX_WORDS) {
      const length = words[to]!.word.length;
      if (to > from && chars + length > MAX_CHARS) break;
      chars += length + 1;
      to++;
    }
    const start = words[from]!.startMs;
    const previous = chunks.at(-1);
    const tooShort = words[to - 1]!.endMs - start < MIN_CHUNK_MS;
    if (previous && tooShort && to - previous.from <= MAX_WORDS + 2) previous.to = to;
    else chunks.push({ startMs: start, endMs: Number.MAX_SAFE_INTEGER, from, to });
    from = to;
  }
  chunks.forEach((chunk, index) => {
    const next = chunks[index + 1];
    if (next) chunk.endMs = next.startMs;
  });
  return chunks;
}

export interface CaptionStyle {
  /** Distance from the bottom of the frame, in pixels. The platforms draw their own buttons there. */
  bottom: number;
  background: string;
  padding: number;
  radius: number;
  fontSize: number;
  uppercase: boolean;
  /** Put the spoken word on a coloured pill instead of colouring its letters. */
  pill: boolean;
}

const STYLES: Record<BrandTheme["captionStyle"], CaptionStyle> = {
  bold: { bottom: 250, background: "transparent", padding: 0, radius: 0, fontSize: 88, uppercase: true, pill: false },
  pill: { bottom: 240, background: "rgba(0,0,0,0.55)", padding: 22, radius: 28, fontSize: 64, uppercase: false, pill: true },
  minimal: { bottom: 230, background: "rgba(0,0,0,0.4)", padding: 14, radius: 18, fontSize: 50, uppercase: false, pill: false },
};

/** On a bright card the words get a dark box, because white letters would drown in it. */
export function captionStyle(theme: BrandTheme, onBright = false): CaptionStyle {
  const style = STYLES[theme.captionStyle];
  return onBright ? { ...style, background: theme.ink, padding: Math.max(style.padding, 14), radius: 28 } : style;
}

/** Height that cards must leave free. It comes from the same limits as the band, so they agree. */
export function captionReserve(style: CaptionStyle): number {
  return Math.ceil(style.bottom + 2 * style.padding + style.fontSize * LARGEST * LINE_HEIGHT);
}

export interface CaptionInput {
  words: CaptionWord[];
  chunks: CaptionChunk[];
  keyWord: number;
  style: CaptionStyle;
  font: string;
  accent: string;
}

/** Draws the band at one moment. Runs in the page, see easing.ts. */
export function drawCaption(input: CaptionInput, ms: number): string {
  const { words, chunks, keyWord, style, font, accent } = input;
  const chunk = chunks.find((entry) => ms >= entry.startMs && ms < entry.endMs) ?? chunks[0];
  if (!chunk) return "";
  // One line, always: if the band wrapped, it would jump each time a word grows. The size follows from
  // the average width of a letter in the two fonts.
  const letters = words.slice(chunk.from, chunk.to).reduce((sum, entry) => sum + entry.word.length + 1, 0);
  const base = Math.min(style.fontSize, 900 / (letters * (font === "Anton" ? 0.48 : 0.6)));
  const spans = words.slice(chunk.from, chunk.to).map((entry, offset) => {
    const isKey = chunk.from + offset === keyWord;
    const active = ms >= entry.startMs && ms < entry.endMs;
    const spoken = ms >= entry.endMs;
    // The size changes with font-size and not with a transform, so the neighbours make room.
    const size = Math.round(base * (isKey ? 1.15 : 1) * (active ? 1.07 : 1));
    const onPill = style.pill && active;
    const colour = onPill ? "#111111" : active || (isKey && spoken) ? accent : spoken ? "#ffffff" : "rgba(255,255,255,0.78)";
    const word = entry.word.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return (
      `<span style="display:inline-block;font-size:${size}px;line-height:1.22;color:${colour};` +
      `padding:${style.pill ? "0 14px" : "0"};border-radius:14px;background:${onPill ? accent : "none"};` +
      `text-shadow:${onPill ? "none" : "0 3px 16px rgba(0,0,0,0.9), 0 0 4px rgba(0,0,0,0.9)"};">${word}</span>`
    );
  });
  // Without a box, a soft shadow behind the words keeps them readable on a bright picture.
  const background =
    style.background === "transparent"
      ? "radial-gradient(ellipse at center, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.38) 55%, rgba(0,0,0,0) 75%)"
      : style.background;
  return (
    `<div style="position:absolute;left:50px;right:50px;bottom:${style.bottom}px;display:flex;justify-content:center;">` +
    `<div style="background:${background};border-radius:${style.radius}px;padding:${style.padding}px ${style.padding + 26}px;` +
    `display:flex;white-space:nowrap;justify-content:center;align-items:baseline;gap:${style.pill ? 4 : 22}px;` +
    `font-family:'${font}',sans-serif;font-weight:${font === "Anton" ? 400 : 800};text-transform:${style.uppercase ? "uppercase" : "none"};">${spans.join("")}</div></div>`
  );
}
