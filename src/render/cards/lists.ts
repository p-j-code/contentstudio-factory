// Cards that show several things.
import { easeOut, easeOutBack } from "../easing.ts";
import type { CardFunction } from "./kit.ts";

/** "This | That": the first panel fades back when the second one arrives. */
export const comparison: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const second = kit.between(t, 0.9, 1.3);
  const panel = (raw: string, good: boolean, style: string) => {
    const colon = raw.indexOf(":");
    const label = colon > 0 ? raw.slice(0, colon) : "";
    const body = colon > 0 ? raw.slice(colon + 1).trim() : raw;
    const colour = good ? theme.ink : theme.paper;
    return (
      `<div style="flex:1;display:flex;flex-direction:column;justify-content:center;border-radius:48px;padding:50px 64px;` +
      `background:${good ? theme.accent : "rgba(255,255,255,0.09)"};color:${colour};${style}">` +
      `<div style="display:flex;align-items:center;gap:28px;font-size:50px;font-weight:700;opacity:0.9;">` +
      `${good ? kit.tick(72, colour, second) : kit.cross(72, colour)}<span>${kit.esc(label)}</span></div>` +
      `<div style="margin-top:26px;font-size:${kit.fit(body, [[20, 110], [40, 88]], 68)}px;font-weight:900;line-height:1.1;text-wrap:balance;">${kit.esc(body)}</div></div>`
    );
  };
  return kit.page(
    input,
    "dark",
    `<div style="flex:1;display:flex;flex-direction:column;gap:36px;">` +
      panel(text.title, false, `${kit.rise(t, 0.05, 100)}filter:brightness(${(1 - 0.25 * second).toFixed(3)});`) +
      panel(text.sub, true, `opacity:${Math.min(1, second * 2).toFixed(3)};transform:scale(${(0.8 + 0.2 * easeOutBack(second)).toFixed(3)});`) +
      `</div>`,
  );
};

/** "One ; Two ; Three": boxes that get ticked. */
export const checklist: CardFunction = (input, kit) => {
  const { t, text, theme, duration } = input;
  const items = text.items.slice(0, 5);
  // Spread the ticks over the first two thirds of the scene, so that they follow the voice.
  const step = Math.min(1.1, Math.max(0.35, (duration * 0.6) / Math.max(1, items.length)));
  const rows = items
    .map((item, index) => {
      const start = 0.1 + index * step;
      const ticked = kit.between(t, start + 0.25, start + 0.5);
      return (
        `<div style="display:flex;align-items:center;gap:44px;${kit.rise(t, start, 90)}">` +
        `<div style="flex:none;width:124px;height:124px;border-radius:34px;display:flex;align-items:center;justify-content:center;border:8px solid ${theme.primary};background:${ticked > 0 ? theme.primary : "transparent"};">${kit.tick(84, theme.paper, ticked)}</div>` +
        `<div style="font-size:${kit.fit(item, [[22, 80], [40, 68]], 56)}px;font-weight:800;line-height:1.18;">${kit.esc(item)}</div></div>`
      );
    })
    .join("");
  return kit.page(input, "light", `<div style="display:flex;flex-direction:column;gap:${items.length > 3 ? 62 : 92}px;">${rows}</div>`);
};

/** "Monday | 40 ; Friday | 95": bars that grow. */
export const chart: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const rows = text.rows.slice(0, 5);
  const highest = Math.max(1, ...rows.map((row) => row.amount ?? 0));
  const bars = rows
    .map((row, index) => {
      const grow = easeOut(kit.between(t, 0.2 + index * 0.25, 1 + index * 0.25));
      const width = 100 * ((row.amount ?? 0) / highest) * grow;
      const strongest = row.amount === highest;
      return (
        `<div style="${kit.rise(t, index * 0.2)}"><div style="display:flex;justify-content:space-between;font-size:58px;font-weight:800;margin-bottom:20px;"><span>${kit.esc(row.label)}</span><span style="color:${strongest ? theme.accent : "inherit"}">${kit.esc(row.value)}</span></div>` +
        `<div style="height:70px;border-radius:20px;background:rgba(255,255,255,0.1);overflow:hidden;"><div style="height:100%;width:${Math.max(0, width).toFixed(2)}%;border-radius:20px;background:${strongest ? theme.accent : "rgba(255,255,255,0.45)"};"></div></div></div>`
      );
    })
    .join("");
  return kit.page(input, "dark", `<div style="display:flex;flex-direction:column;gap:64px;">${bars}</div>`);
};

/** "6 am | Mix ; 8 am | Bake": steps on a line. */
export const timeline: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const rows = text.rows.slice(0, 5);
  const line = easeOut(kit.between(t, 0.1, 0.4 + rows.length * 0.4));
  const steps = rows
    .map((row, index) => {
      const dot = easeOutBack(kit.between(t, 0.2 + index * 0.4, 0.5 + index * 0.4));
      return (
        `<div style="position:relative;padding-left:130px;"><div style="position:absolute;left:0;top:14px;width:64px;height:64px;border-radius:50%;background:${theme.accent};border:12px solid ${theme.paper};box-shadow:0 0 0 6px ${theme.accent};transform:scale(${dot.toFixed(3)});"></div>` +
        `<div style="${kit.rise(t, 0.3 + index * 0.4)}"><div style="font-size:52px;font-weight:700;opacity:0.65;">${kit.esc(row.value ? row.label : `${index + 1}`)}</div>` +
        `<div style="font-size:${kit.fit(row.value || row.label, [[24, 78], [44, 66]], 56)}px;font-weight:800;line-height:1.18;">${kit.esc(row.value || row.label)}</div></div></div>`
      );
    })
    .join("");
  return kit.page(
    input,
    "light",
    `<div style="position:relative;display:flex;flex-direction:column;gap:76px;"><div style="position:absolute;left:28px;top:40px;width:8px;height:${(94 * line).toFixed(1)}%;background:${theme.accent};opacity:0.5;"></div>${steps}</div>`,
  );
};

/** "Good ; Good || Bad ; Bad" */
export const prosCons: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const group = (items: string[], good: boolean, from: number) =>
    `<div style="border-radius:44px;padding:56px;background:${good ? theme.accent : "rgba(255,255,255,0.09)"};color:${good ? theme.ink : theme.paper};${kit.rise(t, from, 100)}">` +
    items
      .slice(0, 3)
      .map(
        (item, index) =>
          `<div style="display:flex;align-items:center;gap:32px;font-size:66px;font-weight:800;line-height:1.2;margin-top:${index ? 34 : 0}px;">${good ? kit.tick(66, theme.ink) : kit.cross(66, theme.paper)}<span>${kit.esc(item)}</span></div>`,
      )
      .join("") +
    `</div>`;
  return kit.page(
    input,
    "dark",
    `<div style="display:flex;flex-direction:column;gap:44px;">${group(text.groups[0], true, 0.05)}${group(text.groups[1], false, 0.7)}</div>`,
  );
};

/** "Flour | 1,200 ; Butter | 800 ; Total | 2,000": a bill whose last row is the total. */
export const receipt: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const rows = text.rows.slice(0, 6);
  const lines = rows
    .map((row, index) => {
      const last = index === rows.length - 1;
      return (
        `<div style="display:flex;justify-content:space-between;gap:40px;font-size:${last ? 80 : 58}px;font-weight:${last ? 900 : 600};` +
        `${last ? `border-top:8px dashed ${theme.ink}44;padding-top:44px;margin-top:20px;` : ""}${kit.rise(t, 0.35 + index * 0.25, 40)}"><span>${kit.esc(row.label)}</span><span>${kit.esc(row.value)}</span></div>`
      );
    })
    .join("");
  return kit.page(
    input,
    "accent",
    `<div style="background:#ffffff;border-radius:20px;padding:84px 70px;box-shadow:0 40px 90px rgba(0,0,0,0.22);transform:rotate(-1.5deg);"><div style="display:flex;flex-direction:column;gap:46px;${kit.rise(t, 0, 300)}">${lines}</div></div>`,
  );
};

/** "Question ; Answer ; Question": a chat, with the sides alternating. */
export const chat: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const bubbles = text.items
    .slice(0, 5)
    .map((item, index) => {
      const mine = index % 2 === 1;
      const pop = easeOutBack(kit.between(t, 0.1 + index * 0.7, 0.4 + index * 0.7));
      return (
        `<div style="align-self:${mine ? "flex-end" : "flex-start"};max-width:82%;border-radius:54px;border-bottom-${mine ? "right" : "left"}-radius:12px;padding:40px 54px;` +
        `background:${mine ? theme.accent : "#ffffff"};color:${theme.ink};font-size:62px;font-weight:700;line-height:1.25;` +
        `transform:scale(${pop.toFixed(3)});transform-origin:${mine ? "right" : "left"} bottom;opacity:${Math.min(1, pop).toFixed(3)};">${kit.esc(item)}</div>`
      );
    })
    .join("");
  return kit.page(input, "dark", `<div style="display:flex;flex-direction:column;gap:44px;">${bubbles}</div>`);
};
