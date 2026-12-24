// Scores an opening line from its wording. The number sorts drafts; it does not predict views.

export const HOOK_READY = 60;

/** Openings that waste the first second. */
const FLAT_OPENING =
  /^\s*(in this (video|reel|post)|today,?\s+(we|i)\b|let me\b|hello\b|hey\b|hi\b|welcome\b|so,?\s|basically\b|friends\b|aaj (hum|main)\b|is video (me|mein)\b|doston\b|namaste\b)/i;

const STRONG = new Set([
  ..."secret mistake warning stop never avoid danger truth trick reason why how beware proof save trap myth real".split(" "),
  ..."sach jhooth galti mat kabhi kyun kaise kya saavdhan nuksan bachao pakka".split(" "),
]);

export function hookScore(text: string): number {
  const line = text.trim();
  if (!line || FLAT_OPENING.test(line)) return 0;
  const words = line.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let score = 10;
  if (/[?\d]/.test(line)) score += 40;
  // Whole words only: "how" is not in "show".
  if (words.some((word) => STRONG.has(word))) score += 30;
  if (words.length >= 2 && words.length <= 12) score += 20;
  return score;
}
