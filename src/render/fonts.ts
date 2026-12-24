// Fonts come from npm (the @fontsource packages, SIL Open Font Licence) and are pasted into the page
// as data, so rendering never needs the network.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const FILES = [
  { family: "Inter", pkg: "@fontsource/inter", weights: [500, 700, 900] },
  { family: "Anton", pkg: "@fontsource/anton", weights: [400] },
];
/** The second range holds the rupee sign and accented letters. */
const RANGES = {
  latin: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2212",
  "latin-ext": "U+0100-0130, U+0132-0151, U+0154-02BA, U+20A0-20AB, U+20AD-20C0, U+1E00-1E9F",
};

let cached: string | undefined;

export function fontFaces(): string {
  cached ??= FILES.flatMap(({ family, pkg, weights }) =>
    weights.flatMap((weight) =>
      Object.entries(RANGES).map(([subset, range]) => {
        const name = pkg.slice(pkg.indexOf("/") + 1);
        const file = require.resolve(`${pkg}/files/${name}-${subset}-${weight}-normal.woff2`);
        const data = readFileSync(file).toString("base64");
        // One file covers the weights around it: 600 uses 700 and 800 uses 900.
        const span = weight === 500 ? "100 500" : weight === 700 ? "501 700" : weight === 900 ? "701 900" : "100 900";
        return `@font-face{font-family:'${family}';font-weight:${span};src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${range};}`;
      }),
    ),
  ).join("\n");
  return cached;
}
