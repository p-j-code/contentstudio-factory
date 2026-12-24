// Helpers for the cards. Runs in the page, see ../easing.ts.
import type { BrandTheme } from "../../types.ts";
import { clamp01, easeOut } from "../easing.ts";
import type { CardText } from "./data.ts";

export interface CardInput {
  /** Seconds since the card appeared. */
  t: number;
  /** Length of the scene in seconds. */
  duration: number;
  text: CardText;
  theme: BrandTheme;
  brandName: string;
  /** Second at which the most important word is spoken, or null. */
  hitAt: number | null;
  /** Pixels at the bottom that belong to the caption. */
  safeBottom: number;
}
/** Draws one moment of a card and returns it as HTML. */
export type CardFunction = (input: CardInput, kit: CardKit) => string;
export type CardKit = ReturnType<typeof createCardKit>;

export function createCardKit() {
  const esc = (value: string) =>
    String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /** Progress from 0 to 1 between two moments, in seconds. */
  const between = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));

  /** Style of something that fades in while it moves up. */
  const rise = (t: number, from: number, distance = 60) => {
    const e = easeOut(between(t, from, from + 0.45));
    return `opacity:${e.toFixed(3)};transform:translateY(${((1 - e) * distance).toFixed(1)}px);`;
  };

  /** Smaller type for longer text, so that it always fits. */
  const fit = (text: string, sizes: [maxLength: number, size: number][], smallest: number) => {
    for (const [maxLength, size] of sizes) if (text.length <= maxLength) return size;
    return smallest;
  };

  /** The full-frame background and the area in which a card may place its content. */
  const page = (input: CardInput, look: "dark" | "light" | "accent", content: string, justify = "center") => {
    const { primary, accent, ink, paper, fontHead } = input.theme;
    const background =
      look === "dark"
        ? `radial-gradient(120% 80% at 50% 20%, ${primary} 0%, ${ink} 100%)`
        : look === "light"
          ? `radial-gradient(130% 90% at 50% 15%, #ffffff 0%, ${paper} 70%)`
          : `linear-gradient(160deg, ${accent} 0%, ${accent} 55%, ${paper} 160%)`;
    return (
      `<div style="position:absolute;inset:0;background:${background};color:${look === "dark" ? paper : ink};` +
      `font-family:'${fontHead}',sans-serif;display:flex;flex-direction:column;justify-content:${justify};` +
      `padding:240px 90px ${input.safeBottom + 70}px;">${content}</div>`
    );
  };

  const tick = (size: number, colour: string, progress = 1) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="3.4" ` +
    `stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M4 12.5l5.2 5.2L20 6.8" ` +
    `stroke-dasharray="24" stroke-dashoffset="${(24 * (1 - progress)).toFixed(2)}"/></svg>`;
  const cross = (size: number, colour: string) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="3.4" ` +
    `stroke-linecap="round" style="flex:none"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

  return { esc, between, rise, fit, page, tick, cross };
}
