// Opening cards. They have about one second to stop someone from scrolling on.
import { easeOut, easeOutBack } from "../easing.ts";
import type { CardFunction } from "./kit.ts";

/** Second at which the stamp or the last letter lands. The sound effect is placed on it. */
export const HOOK_LANDS_AT = 0.45;

/** "WORD | line": a stamp that hits the screen. */
export const hookStamp: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const fall = easeOut(kit.between(t, 0.12, 0.45));
  const scale = 3.4 - 2.4 * fall;
  const after = kit.between(t, 0.45, 0.8);
  // The frame shakes for a moment after the impact.
  const shake = t >= 0.45 ? Math.sin(t * 90) * 14 * (1 - after) : 0;
  const ring = easeOut(kit.between(t, 0.45, 1));
  const size = kit.fit(text.title, [[4, 330], [6, 270], [9, 200]], 150);
  return kit.page(
    input,
    "dark",
    `<div style="position:absolute;left:50%;top:44%;width:${1500 * ring}px;height:${1500 * ring}px;border-radius:50%;` +
      `border:10px solid ${theme.accent};opacity:${((1 - ring) * (t >= 0.45 ? 0.7 : 0)).toFixed(3)};transform:translate(-50%,-50%);"></div>` +
      `<div style="text-align:center;transform:translate(${shake.toFixed(1)}px,${(shake * 0.6).toFixed(1)}px);">` +
      `<div style="display:inline-block;transform:rotate(-7deg) scale(${scale.toFixed(3)});opacity:${fall.toFixed(3)};` +
      `border:16px solid ${theme.accent};border-radius:36px;padding:24px 64px 34px;color:${theme.accent};` +
      `font-family:'Anton',sans-serif;font-size:${size}px;line-height:1.1;text-transform:uppercase;">${kit.esc(text.title)}</div>` +
      `<div style="margin-top:110px;font-size:${kit.fit(text.sub, [[30, 92], [60, 78]], 64)}px;font-weight:800;line-height:1.18;` +
      `text-wrap:balance;${kit.rise(t, 0.6)}">${kit.esc(text.sub)}</div></div>`,
  );
};

/** "WORD | line": one huge word, letter by letter. */
export const hookWord: CardFunction = (input, kit) => {
  const { t, text, theme } = input;
  const letters = [...text.title];
  const step = 0.3 / Math.max(1, letters.length - 1);
  const size = Math.min(520, Math.floor(1500 / Math.max(3, letters.length)));
  const word = letters
    .map((letter, index) => {
      const e = easeOutBack(kit.between(t, index * step, index * step + 0.15));
      return `<span style="display:inline-block;transform:translateY(${((1 - e) * -260).toFixed(1)}px) scale(${(0.6 + 0.4 * e).toFixed(3)});opacity:${Math.min(1, e).toFixed(3)};white-space:pre;">${kit.esc(letter)}</span>`;
    })
    .join("");
  const line = easeOut(kit.between(t, 0.45, 0.85));
  return kit.page(
    input,
    "accent",
    `<div style="text-align:center;"><div style="font-family:'Anton',sans-serif;font-size:${size}px;line-height:1.15;text-transform:uppercase;">${word}</div>` +
      `<div style="height:14px;width:${(line * 420).toFixed(0)}px;background:${theme.ink};margin:30px auto 60px;border-radius:7px;"></div>` +
      `<div style="font-size:${kit.fit(text.sub, [[30, 88], [60, 74]], 62)}px;font-weight:800;line-height:1.2;text-wrap:balance;${kit.rise(t, 0.6)}">${kit.esc(text.sub)}</div></div>`,
  );
};
