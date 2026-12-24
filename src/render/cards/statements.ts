// Cards that say one thing.
import { easeOut, easeOutBack } from "../easing.ts";
import type { CardFunction } from "./kit.ts";

/** "Headline" or "Headline | line": the words arrive one after another. */
export const headline: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const size = kit.fit(text.title, [[18, 168], [34, 138], [60, 112]], 88);
  const words = text.title.split(/\s+/);
  const html = words
    .map((word, index) => `<span style="display:inline-block;margin-right:0.26em;${kit.rise(t, 0.05 + index * 0.09, 80)}">${kit.esc(word)}</span>`)
    .join("");
  const done = 0.2 + words.length * 0.09;
  return kit.page(
    input,
    "dark",
    `<div style="width:150px;height:16px;border-radius:8px;background:${theme.accent};margin-bottom:56px;transform-origin:left;transform:scaleX(${easeOut(kit.between(t, 0, 0.4)).toFixed(3)});"></div>` +
      `<div style="font-size:${size}px;font-weight:900;line-height:1.06;letter-spacing:-0.02em;">${html}</div>` +
      (text.sub
        ? `<div style="margin-top:56px;font-size:62px;font-weight:600;line-height:1.3;opacity:0.9;"><div style="${kit.rise(t, done)}">${kit.esc(text.sub)}</div></div>`
        : ""),
  );
};

/** "30% | less waste": the number counts up and lands when it is spoken. */
export const bigNumber: CardFunction = (input, kit) => {
  const { t, text, theme, hitAt, duration } = input;
  const match = /^(\D*)(\d[\d,]*)(\.\d+)?(.*)$/s.exec(text.title);
  const landsAt = Math.min(duration * 0.6, Math.max(0.6, hitAt ?? 0.8));
  let shown = text.title;
  if (match) {
    const target = Number(match[2]!.replace(/,/g, ""));
    const now = Math.round(target * easeOut(kit.between(t, 0.1, landsAt)));
    shown = `${match[1]}${now.toLocaleString("en-IN")}${match[3] ?? ""}${match[4]}`;
  }
  const bump = 1 + 0.12 * Math.sin(Math.PI * kit.between(t, landsAt, landsAt + 0.3));
  const size = kit.fit(text.title, [[3, 460], [5, 340], [8, 240]], 170);
  return kit.page(
    input,
    "dark",
    `<div style="text-align:center;"><div style="font-family:'Anton',sans-serif;font-size:${size}px;line-height:1.1;color:${theme.accent};transform:scale(${bump.toFixed(3)});">${kit.esc(shown)}</div>` +
      `<div style="margin-top:40px;font-size:${kit.fit(text.sub, [[24, 92], [50, 74]], 62)}px;font-weight:800;line-height:1.2;text-wrap:balance;${kit.rise(t, 0.35)}">${kit.esc(text.sub)}</div></div>`,
  );
};

/** "MYTH | The claim": the claim, then the verdict on top. */
export const verdict: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const stamp = easeOut(kit.between(t, 0.7, 0.95));
  return kit.page(
    input,
    "light",
    `<div style="background:#ffffff;border-radius:44px;padding:90px 76px 170px;box-shadow:0 30px 80px rgba(0,0,0,0.14);${kit.rise(t, 0.05, 120)}">` +
      `<div style="font-size:${kit.fit(text.sub, [[40, 100], [80, 82]], 66)}px;font-weight:800;line-height:1.2;text-wrap:balance;">${kit.esc(text.sub)}</div></div>` +
      `<div style="align-self:flex-end;margin-top:-130px;margin-right:10px;background:${theme.primary};color:${theme.paper};` +
      `font-family:'Anton',sans-serif;font-size:${kit.fit(text.title, [[6, 170], [12, 120]], 90)}px;line-height:1.15;text-transform:uppercase;` +
      `padding:16px 54px 24px;border-radius:26px;opacity:${stamp.toFixed(3)};transform:rotate(-6deg) scale(${(2.2 - 1.2 * stamp).toFixed(3)});">${kit.esc(text.title)}</div>`,
  );
};

/** "Quote — Source" */
export const quote: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  return kit.page(
    input,
    "light",
    `<div style="font-family:'Anton',sans-serif;font-size:420px;line-height:0.8;height:210px;color:${theme.accent};transform:scale(${easeOutBack(kit.between(t, 0, 0.4)).toFixed(3)});transform-origin:left top;">“</div>` +
      `<div style="font-size:${kit.fit(text.title, [[60, 104], [120, 84]], 66)}px;font-weight:800;line-height:1.2;${kit.rise(t, 0.2)}">${kit.esc(text.title)}</div>` +
      (text.sub ? `<div style="margin-top:60px;font-size:52px;font-weight:600;opacity:0.75;"><div style="${kit.rise(t, 0.55)}">${kit.esc(text.sub)}</div></div>` : ""),
  );
};

/** "Problem ; Ask": the closing card. */
export const offer: CardFunction = (input, kit) => {
  const { t, text, theme, brandName } = input;
  const ask = text.sub || text.title;
  const button = easeOutBack(kit.between(t, 0.6, 1));
  const glow = 0.5 + 0.5 * Math.sin(t * 4);
  return kit.page(
    input,
    "dark",
    `<div style="text-align:center;">` +
      (text.sub ? `<div style="font-size:${kit.fit(text.title, [[24, 104], [50, 86]], 70)}px;font-weight:800;line-height:1.18;text-wrap:balance;${kit.rise(t, 0.05)}">${kit.esc(text.title)}</div>` : "") +
      `<div style="display:inline-block;margin-top:100px;background:${theme.accent};color:${theme.ink};border-radius:999px;padding:46px 74px;` +
      `font-size:${kit.fit(ask, [[24, 70], [40, 58]], 48)}px;font-weight:900;line-height:1.15;text-wrap:balance;transform:scale(${button.toFixed(3)});` +
      `box-shadow:0 0 ${(40 + 50 * glow).toFixed(0)}px ${theme.accent}66;">${kit.esc(ask)}</div>` +
      `<div style="margin-top:90px;font-size:50px;font-weight:700;letter-spacing:0.02em;opacity:0.85;"><div style="${kit.rise(t, 1)}">${kit.esc(brandName)}</div></div></div>`,
  );
};

/** Text on top of a photo or a video. The background stays visible. */
export const caption: CardFunction = (input, kit) => {
  const { t, text, theme, safeBottom } = input;
  return (
    `<div style="position:absolute;inset:0;background:linear-gradient(180deg, rgba(0,0,0,0.05) 35%, rgba(0,0,0,0.72) 78%);"></div>` +
    `<div style="position:absolute;left:80px;right:80px;bottom:${safeBottom + 80}px;color:#ffffff;font-family:'${theme.fontHead}',sans-serif;">` +
    `<div style="width:130px;height:14px;border-radius:7px;background:${theme.accent};margin-bottom:36px;transform-origin:left;transform:scaleX(${easeOut(kit.between(t, 0.1, 0.5)).toFixed(3)});"></div>` +
    `<div style="font-size:${kit.fit(text.title, [[24, 122], [44, 98]], 78)}px;font-weight:900;line-height:1.08;letter-spacing:-0.015em;text-shadow:0 4px 30px rgba(0,0,0,0.5);${kit.rise(t, 0.15)}">${kit.esc(text.title)}</div>` +
    (text.sub ? `<div style="margin-top:28px;font-size:56px;font-weight:600;line-height:1.3;text-shadow:0 3px 20px rgba(0,0,0,0.6);${kit.rise(t, 0.4)}">${kit.esc(text.sub)}</div>` : "") +
    `</div>`
  );
};
