// Still pictures: the cards of a carousel and the cover of a reel.
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Brand, Card } from "../types.ts";
import { openPage, withBrowser } from "./browser.ts";
import { amountIn } from "./cards/data.ts";
import { createCardKit } from "./cards/kit.ts";
import { fontFaces } from "./fonts.ts";

export const SLIDE = { width: 1080, height: 1350 };
export const COVER = { width: 1080, height: 1920 };
/** Instagram's profile grid shows only the middle of a reel cover, so the title stays inside it. */
const COVER_SAFE_EDGE = 420;

const { esc, fit, tick, cross } = createCardKit();
const lines = (text: string | undefined) => (text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);

const title = (text: string | undefined, sizes: [number, number][] = [[24, 128], [48, 100]], smallest = 78) =>
  `<h1 style="font-size:${fit(text ?? "", sizes, smallest)}px;">${esc(text ?? "")}</h1>`;
const body = (text: string | undefined, size = 48) =>
  text ? `<p style="font-size:${size}px;">${lines(text).map(esc).join("<br>")}</p>` : "";

/** "40:Monday|95:Friday" as pairs of value and label. */
export function panelRows(text: string | undefined): { value: string; label: string; amount: number }[] {
  return (text ?? "")
    .split(/[|\n]/)
    .filter((row) => row.includes(":"))
    .map((row) => {
      const colon = row.indexOf(":");
      return { value: row.slice(0, colon).trim(), label: row.slice(colon + 1).trim() };
    })
    .filter((row) => row.value && row.label)
    .map((row) => ({ ...row, amount: amountIn(row.value) ?? 0 }));
}

interface Drawing {
  look: "dark" | "light" | "accent" | "photo";
  html: string;
}

function draw(card: Card, brand: Brand, first: boolean, last: boolean): Drawing {
  const { theme } = brand;
  const picture = card.imagePath ? pathToFileURL(card.imagePath).href : undefined;
  const bar = `<div style="width:140px;height:16px;border-radius:8px;background:${theme.accent};"></div>`;

  if (card.layout === "image-bg" && picture) {
    return {
      look: "photo",
      html:
        `<img src="${esc(picture)}" class="back"><div class="back" style="background:linear-gradient(180deg,rgba(0,0,0,.05) 30%,rgba(0,0,0,.78) 85%);"></div>` +
        `<div style="margin-top:auto;position:relative;display:grid;gap:34px;">${bar}${title(card.headline)}${body(card.body)}</div>`,
    };
  }
  if (card.layout === "image-top" && picture) {
    return {
      look: "light",
      html:
        `<img src="${esc(picture)}" style="position:absolute;left:0;top:0;width:100%;height:640px;object-fit:cover;">` +
        `<div style="margin-top:600px;display:grid;gap:30px;">${title(card.headline, [[24, 92], [48, 78]], 64)}${body(card.body, 44)}</div>`,
    };
  }
  switch (card.layout) {
    case "stat-hero": {
      const match = /^(\S*\d\S*)\s*(.*)$/s.exec(card.headline ?? "");
      return {
        look: "dark",
        html: `<div style="display:grid;gap:40px;"><div style="font:400 ${fit(match?.[1] ?? "", [[3, 460], [5, 340]], 230)}px/1.05 Anton;color:${theme.accent};">${esc(match?.[1] ?? card.headline ?? "")}</div>${title(match?.[2], [[30, 92]], 74)}${body(card.body)}</div>`,
      };
    }
    case "list-numbered":
      return {
        look: "light",
        html:
          `<div style="display:grid;gap:64px;">${title(card.headline, [[24, 104], [48, 88]], 72)}<div style="display:grid;gap:44px;">` +
          lines(card.body)
            .slice(0, 6)
            .map(
              (line, index) =>
                `<div style="display:flex;align-items:center;gap:40px;"><div style="flex:none;width:104px;height:104px;border-radius:30px;background:${theme.primary};color:${theme.paper};display:grid;place-items:center;font:400 58px Anton;">${index + 1}</div><div style="font-size:54px;font-weight:700;line-height:1.22;">${esc(line)}</div></div>`,
            )
            .join("") +
          `</div></div>`,
      };
    case "before-after": {
      const [before = "", after = ""] = lines(card.body);
      const side = (raw: string, good: boolean) => {
        const colon = raw.indexOf(":");
        const colour = good ? theme.ink : theme.paper;
        return `<div style="border-radius:44px;padding:52px 56px;background:${good ? theme.accent : "rgba(255,255,255,.1)"};color:${colour};"><div style="display:flex;align-items:center;gap:24px;font-size:42px;font-weight:700;opacity:.9;">${good ? tick(58, colour) : cross(58, colour)}${esc(colon > 0 ? raw.slice(0, colon) : "")}</div><div style="margin-top:18px;font-size:62px;font-weight:900;line-height:1.14;">${esc(colon > 0 ? raw.slice(colon + 1).trim() : raw)}</div></div>`;
      };
      return {
        look: "dark",
        html: `<div style="display:grid;gap:48px;">${title(card.headline, [[24, 100], [48, 84]], 70)}${side(before, false)}${side(after, true)}</div>`,
      };
    }
    case "data-panel": {
      const rows = panelRows(card.body).slice(0, 5);
      const highest = Math.max(1, ...rows.map((row) => row.amount));
      return {
        look: "dark",
        html:
          `<div style="display:grid;gap:60px;">${title(card.headline, [[24, 100], [48, 84]], 70)}<div style="display:grid;gap:42px;">` +
          rows
            .map(
              (row, index) =>
                `<div><div style="display:flex;justify-content:space-between;font-size:48px;font-weight:800;margin-bottom:16px;"><span>${esc(row.label)}</span><span>${esc(row.value)}</span></div><div style="height:52px;border-radius:16px;background:rgba(255,255,255,.1);"><div style="height:100%;border-radius:16px;width:${((100 * row.amount) / highest).toFixed(1)}%;background:${index === rows.length - 1 ? theme.accent : "rgba(255,255,255,.45)"};"></div></div></div>`,
            )
            .join("") +
          `</div></div>`,
      };
    }
    case "full-quote":
      return {
        look: "light",
        html: `<div style="display:grid;gap:30px;"><div style="font:400 380px/.8 Anton;height:180px;color:${theme.accent};">“</div>${title(card.headline, [[60, 92], [120, 74]], 60)}${body(card.body, 44)}</div>`,
      };
    default:
      return {
        look: first ? "dark" : last ? "accent" : "light",
        html: `<div style="display:grid;gap:46px;">${last ? "" : bar}${title(card.headline)}${body(card.body, 54)}</div>`,
      };
  }
}

function slideHtml(card: Card, brand: Brand, index: number, total: number): string {
  const { theme, branding } = brand;
  const { look, html } = draw(card, brand, index === 0, index === total - 1);
  const light = look === "light" || look === "accent";
  const background = {
    dark: `radial-gradient(120% 90% at 20% 0%, ${theme.primary}, ${theme.ink})`,
    light: `linear-gradient(180deg, #ffffff, ${theme.paper})`,
    accent: theme.accent,
    photo: theme.ink,
  }[look];
  return page(
    SLIDE,
    `background:${background};color:${light ? theme.ink : "#ffffff"};font-family:'${theme.fontHead}',sans-serif;padding:120px 90px 150px;`,
    html +
      `<div style="position:absolute;left:90px;right:90px;bottom:60px;display:flex;justify-content:space-between;font-size:34px;font-weight:700;opacity:.75;"><span>${esc(branding.footer ?? brand.name)}</span><span>${index + 1} / ${total}</span></div>`,
  );
}

function coverHtml(topic: string, brand: Brand, image?: string): string {
  const { theme } = brand;
  const back = image
    ? `<img src="${esc(pathToFileURL(image).href)}" class="back"><div class="back" style="background:rgba(0,0,0,.52);"></div>`
    : "";
  return page(
    COVER,
    `background:radial-gradient(120% 80% at 50% 20%, ${theme.primary}, ${theme.ink});color:#ffffff;font-family:'${theme.fontHead}',sans-serif;padding:${COVER_SAFE_EDGE}px 100px;`,
    `${back}<div style="position:relative;display:grid;gap:56px;"><div style="width:180px;height:20px;border-radius:10px;background:${theme.accent};"></div>` +
      `${title(topic, [[24, 156], [48, 124], [80, 100]], 80)}<p style="font-size:52px;font-weight:700;">${esc(brand.name)}</p></div>`,
  );
}

const page = (size: { width: number; height: number }, style: string, html: string) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces()}
* { margin: 0; padding: 0; box-sizing: border-box; }
body { position: relative; width: ${size.width}px; height: ${size.height}px; overflow: hidden; display: flex; flex-direction: column; justify-content: center; ${style} }
h1 { font-weight: 900; line-height: 1.08; letter-spacing: -0.02em; text-wrap: balance; overflow-wrap: anywhere; }
p { font-weight: 500; line-height: 1.38; opacity: 0.92; }
.back { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
</style></head><body>${html}</body></html>`;

async function screenshot(pages: { html: string; file: string }[], size: { width: number; height: number }): Promise<void> {
  await withBrowser(async (browser) => {
    const tab = await openPage(browser, size.width, size.height);
    for (const { html, file } of pages) {
      const source = `${file}.html`;
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(source, html);
      await tab.goto(pathToFileURL(source).href, { waitUntil: "load" });
      await tab.evaluate("document.fonts.ready.then(() => true)");
      await tab.screenshot({ path: file as `${string}.png`, type: "png" });
      await rm(source);
    }
  });
}

/** One PNG per card, named card_1.png, card_2.png and so on. */
export async function renderCarousel(cards: Card[], brand: Brand, dir: string): Promise<string[]> {
  const pages = cards.map((card, index) => ({
    html: slideHtml(card, brand, index, cards.length),
    file: path.join(dir, `card_${index + 1}.png`),
  }));
  await screenshot(pages, SLIDE);
  return pages.map((entry) => entry.file);
}

export async function renderCover(topic: string, brand: Brand, file: string, image?: string): Promise<string> {
  await screenshot([{ html: coverHtml(topic, brand, image), file }], COVER);
  return file;
}
