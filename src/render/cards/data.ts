// The deriver gives each card one line of text. The text is split here, in Node, so the drawing code
// in the page only has to draw.
//
//   |   separates two or three parts      "STOP! | Your fridge is ageing your bread"
//   ;   separates items or rows           "Cool the loaf ; Bag it ; Freeze the rest"
//   ||  separates two groups of items     "Soft ; Fresh || Dry ; Firm"
//   " — " or " - " separates a quote from its source

export interface CardRow {
  label: string;
  value: string;
  /** The number in `value`, or null. Bars are only drawn for real numbers. */
  amount: number | null;
}
export interface CardText {
  /** Everything before the first separator. */
  title: string;
  sub: string;
  extra: string;
  items: string[];
  rows: CardRow[];
  groups: [string[], string[]];
}

const split = (text: string, separator: string | RegExp): string[] =>
  text.split(separator).map((part) => part.trim()).filter(Boolean);

export function amountIn(value: string): number | null {
  const match = /-?\d[\d,]*(?:\.\d+)?/.exec(value);
  return match ? Number(match[0].replaceAll(",", "")) : null;
}

export function parseCardText(raw: string | undefined): CardText {
  const text = (raw ?? "").trim();
  const [left = "", right = ""] = text.split("||");
  const items = split(text, /;|\|\|/);
  const quote = /^(.*\S)\s+[—–-]\s+(\S.*)$/s.exec(text);
  const parts = text.includes("|") ? split(text, "|") : items.length > 1 ? items : quote ? [quote[1]!, quote[2]!] : [text];
  return {
    title: parts[0] ?? "",
    sub: parts[1] ?? "",
    extra: parts[2] ?? "",
    items,
    rows: items.map((item) => {
      const [label = "", value = ""] = split(item, "|");
      return { label, value, amount: amountIn(value) };
    }),
    groups: [split(left, ";"), split(right, ";")],
  };
}
