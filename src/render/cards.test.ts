import assert from "node:assert/strict";
import { test } from "node:test";
import { acme, scene } from "../testing.ts";
import { parseCardText } from "./cards/data.ts";
import { cardIdIn, cardMenu, CARDS, fallbackCard } from "./cards/index.ts";
import { panelRows } from "./slides.ts";
import { slotBounds, stageHtml } from "./stageScene.ts";

test("card text is split into parts, rows and groups", () => {
  assert.deepEqual(parseCardText("STOP! | Your fridge is ageing your bread").title, "STOP!");
  assert.deepEqual(parseCardText("Flour | ₹1,800 ; Yeast | none").rows, [
    { label: "Flour", value: "₹1,800", amount: 1800 },
    { label: "Yeast", value: "none", amount: null },
  ]);
  assert.deepEqual(parseCardText("Soft ; Fresh || Dry").groups, [["Soft", "Fresh"], ["Dry"]]);
  const quote = parseCardText("Good bread needs time — A baker's rule");
  assert.deepEqual([quote.title, quote.sub], ["Good bread needs time", "A baker's rule"]);
  assert.equal(parseCardText(undefined).title, "");
});

test("a hyphen inside a word does not split a line", () => {
  assert.equal(parseCardText("A 12-hour dough").title, "A 12-hour dough");
});

test("only cards from the catalogue are accepted", () => {
  assert.equal(cardIdIn("card:checklist"), "checklist");
  assert.equal(cardIdIn("CARD:Hook-Stamp please"), "hook-stamp");
  assert.equal(cardIdIn("card:constructor"), undefined);
  assert.equal(cardIdIn("a baker at work"), undefined);
});

test("the model is offered every card except the automatic one", () => {
  const menu = cardMenu();
  for (const id of Object.keys(CARDS)) assert.equal(menu.includes(`card:${id} `), id !== "caption", id);
});

test("the fallback card follows the shape of the text", () => {
  assert.equal(fallbackCard(0, 5, "a ; b"), "hook-stamp");
  assert.equal(fallbackCard(4, 5, "a ; b"), "offer");
  assert.equal(fallbackCard(2, 5, "a ; b || c"), "pros-cons");
  assert.equal(fallbackCard(2, 5, "Mon | 40 ; Fri | 95"), "chart");
  assert.equal(fallbackCard(2, 5, "one ; two"), "checklist");
  assert.equal(fallbackCard(2, 5, "plain words"), "headline");
});

test("the slots of a split view fill the frame without overlapping", () => {
  for (const orientation of ["horizontal", "vertical"] as const) {
    for (const ratio of ["50/50", "60/40", "70/30"] as const) {
      const [a, b] = slotBounds(scene({ composition: "SPLIT-VIEW", splitConfig: { orientation, ratio }, sources: [scene().sources[0]!, { slot: "secondary", type: "STOCK-IMAGE", imagePath: "b.jpg" }] }));
      assert.equal(a.width * a.height + b!.width * b!.height, 1080 * 1920, `${orientation} ${ratio}`);
    }
  }
});

test("text from the model cannot become part of the page", () => {
  const html = stageHtml(scene({ textOverlay: '</script><img src=x onerror="alert(1)">' }), acme(), 0);
  assert.equal(html.match(/<\/script>/g)!.length, 1);
  assert.ok(!html.includes("<img src=x"));
});

test("the page needs nothing from the network", () => {
  const html = stageHtml(scene(), acme(), 0);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/);
});

test("chart rows need a value and a label", () => {
  assert.deepEqual(panelRows("40:Monday|95:Friday|broken"), [
    { value: "40", label: "Monday", amount: 40 },
    { value: "95", label: "Friday", amount: 95 },
  ]);
});
