// Curves for everything that moves.
//
// Functions in this file, in camera.ts and in cards/ run in two places: in Node, where the tests call
// them, and in the browser page, where their source text is pasted in. So they may only use their
// arguments and each other, and they must give the same result every time: a frame that is rendered
// twice has to be identical.

export function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

export function easeOut(t: number): number {
  const left = 1 - clamp01(t);
  return 1 - left * left * left;
}

export function easeInOut(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Goes past 1 and settles back, which makes an entrance feel like an object and not like a slide. */
export function easeOutBack(t: number): number {
  const x = clamp01(t) - 1;
  return 1 + 2.70158 * x * x * x + 1.70158 * x * x;
}

/** Quick attack, one soft overshoot, then still. */
export function spring(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.exp(-6 * x) * Math.cos(7.5 * x);
}

/** A bump that is 1 at `center` and 0 outside `center ± width`. */
export function pulse(t: number, center: number, width: number): number {
  const distance = Math.abs(t - center);
  if (!(width > 0) || !(distance < width)) return 0;
  const c = Math.cos((distance / width) * (Math.PI / 2));
  return c * c;
}

/** Slow, repeatable wobble between -1 and 1, for a hand-held feel. */
export function wobble(t: number, seed: number): number {
  const s = seed * 12.9898;
  return (
    Math.sin(t * 6.283 + s) * 0.55 +
    Math.sin(t * 14.71 + s * 1.7 + 1.3) * 0.3 +
    Math.sin(t * 33.83 + s * 2.3 + 4.1) * 0.15
  );
}

export const EASING_FUNCTIONS = [clamp01, lerp, easeOut, easeInOut, easeOutBack, spring, pulse, wobble];
