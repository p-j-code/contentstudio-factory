// Builds the web page for one shot of a scene. The page does not run by itself: the exporter calls
// `window.stage.setTime(ms)` for every frame, and everything on the page (cards, captions, camera,
// video) is drawn for exactly that moment.
import { pathToFileURL } from "node:url";
import { DEFAULT_SCENE_MS, type Brand, type Scene, type SceneSource, type SplitConfig } from "../types.ts";
import { cameraAt, cameraFor, keyWordIndex } from "./camera.ts";
import { captionReserve, captionStyle, chunkCaptionWords, drawCaption } from "./captionBand.ts";
import { CARDS, type CardId } from "./cards/index.ts";
import { parseCardText, type CardText } from "./cards/data.ts";
import { createCardKit } from "./cards/kit.ts";
import { EASING_FUNCTIONS } from "./easing.ts";
import { fontFaces } from "./fonts.ts";

export const STAGE_WIDTH = 1080;
export const STAGE_HEIGHT = 1920;
/** Space at the bottom for cards when a scene has no caption. */
const EMPTY_CAPTION_RESERVE = 260;

interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
const FULL: Bounds = { left: 0, top: 0, width: STAGE_WIDTH, height: STAGE_HEIGHT };
const PIP_WIDTH = { small: 260, medium: 340, large: 420 } as const;

/** Where the two pictures of a scene go. */
export function slotBounds(scene: Pick<Scene, "composition" | "splitConfig">): [Bounds, Bounds | null] {
  const split: SplitConfig = scene.splitConfig ?? {};
  switch (scene.composition) {
    case "SOLO":
      return [FULL, null];
    case "OVERLAY":
      return [FULL, FULL];
    case "PIP": {
      const width = PIP_WIDTH[split.size ?? "medium"];
      const left = split.position === "top-left" ? 40 : STAGE_WIDTH - width - 40;
      // Always at the top: the caption is at the bottom.
      return [FULL, { left, top: 100, width, height: Math.round((width * 16) / 9) }];
    }
    case "SPLIT-VIEW": {
      const share = Number((split.ratio ?? "50/50").split("/")[0]) / 100;
      if (split.orientation === "horizontal") {
        const width = Math.round(STAGE_WIDTH * share);
        const rest = STAGE_WIDTH - width;
        return split.primary === "right"
          ? [{ ...FULL, left: rest, width }, { ...FULL, width: rest }]
          : [{ ...FULL, width }, { ...FULL, left: width, width: rest }];
      }
      const height = Math.round(STAGE_HEIGHT * share);
      const rest = STAGE_HEIGHT - height;
      return split.primary === "bottom"
        ? [{ ...FULL, top: rest, height }, { ...FULL, height: rest }]
        : [{ ...FULL, height }, { ...FULL, top: height, height: rest }];
    }
  }
}

const esc = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const place = (b: Bounds) => `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;`;
/** JSON that is safe inside a script element. */
const inline = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");

function media(source: SceneSource | undefined): string {
  if (source?.videoPath) {
    return `<video class="media" src="${esc(pathToFileURL(source.videoPath).href)}" muted playsinline preload="auto"></video>`;
  }
  if (source?.imagePath) return `<img class="media" src="${esc(pathToFileURL(source.imagePath).href)}" alt="">`;
  return "";
}

/** The line between the two halves of a split view, with an optional badge such as "VS". */
function divider(scene: Scene, primary: Bounds, secondary: Bounds, brand: Brand): string {
  const { accent, ink } = brand.theme;
  const stacked = scene.splitConfig?.orientation !== "horizontal";
  const seam = stacked ? Math.max(primary.top, secondary.top) : Math.max(primary.left, secondary.left);
  const bar = stacked
    ? { left: 0, top: seam - 4, width: STAGE_WIDTH, height: 8 }
    : { left: seam - 4, top: 0, width: 8, height: STAGE_HEIGHT };
  const badge = scene.splitConfig?.badge?.slice(0, 12);
  const [x, y] = stacked ? [STAGE_WIDTH / 2, seam] : [seam, STAGE_HEIGHT / 2];
  return (
    `<div class="slot" style="${place(bar)}z-index:6;background:${accent};"></div>` +
    (badge
      ? `<div style="position:absolute;z-index:6;left:${x}px;top:${y}px;transform:translate(-50%,-50%);background:${accent};color:${ink};font:900 46px 'Inter';padding:14px 32px;border-radius:999px;">${esc(badge)}</div>`
      : "")
  );
}

interface PageData {
  camera: ReturnType<typeof cameraFor>;
  durationMs: number;
  card: { id: CardId; text: CardText } | null;
  card2: { id: CardId; text: CardText } | null;
  theme: Brand["theme"];
  brandName: string;
  hitAt: number | null;
  safeBottom: number;
  caption: Parameters<typeof drawCaption>[0] | null;
}

/** Runs in the page and connects everything above. */
function runStage(data: PageData, draw: Record<string, (typeof CARDS)[CardId]["draw"]>, kit: ReturnType<typeof createCardKit>) {
  const $ = (id: string) => document.getElementById(id)!;
  const videos = [...document.querySelectorAll("video")];
  const settled = (target: EventTarget, events: string[], ms: number) =>
    new Promise<void>((done) => {
      for (const event of events) target.addEventListener(event, () => done(), { once: true });
      setTimeout(done, ms);
    });
  const painted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  const drawCard = (slot: string, card: PageData["card"], t: number) => {
    if (!card) return;
    const input = {
      t,
      duration: data.durationMs / 1000,
      text: card.text,
      theme: data.theme,
      brandName: data.brandName,
      hitAt: data.hitAt,
      safeBottom: data.safeBottom,
    };
    $(slot).innerHTML = draw[card.id]!(input, kit);
  };

  return {
    async ready() {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((image) => (image.complete ? undefined : settled(image, ["load", "error"], 8000))),
      );
      await Promise.all(videos.map((video) => (video.readyState >= 2 ? undefined : settled(video, ["loadeddata", "error"], 15000))));
      const broken = [...document.images].filter((image) => image.naturalWidth === 0).length + videos.filter((video) => video.error).length;
      if (broken > 0) throw new Error(`${broken} picture or video could not be loaded`);
      await painted();
    },
    async setTime(ms: number) {
      const t = ms / 1000;
      const move = cameraAt(data.camera, ms / data.durationMs);
      $("camera").style.transform = `translate(${move.x.toFixed(3)}%, ${move.y.toFixed(3)}%) scale(${move.scale.toFixed(4)})`;
      drawCard("card", data.card, t);
      drawCard("card2", data.card2, t);
      if (data.caption) $("caption").innerHTML = drawCaption(data.caption, ms);
      await Promise.all(
        videos.map((video) => {
          // A clip that is shorter than the scene starts again.
          const target = video.duration > 0 ? t % video.duration : 0;
          if (Math.abs(video.currentTime - target) < 0.001) return undefined;
          const seeked = settled(video, ["seeked"], 400);
          video.currentTime = target;
          return seeked;
        }),
      );
      await painted();
    },
  };
}



export function stageHtml(scene: Scene, brand: Brand, index: number): string {
  const { theme } = brand;
  const durationMs = scene.durationMs ?? DEFAULT_SCENE_MS;
  const primary = scene.sources.find((source) => source.slot === "primary") ?? scene.sources[0];
  const secondary = scene.sources.find((source) => source.slot === "secondary");
  const [primaryBounds, secondaryBounds] = slotBounds(scene);
  const words = scene.captionWords ?? [];
  const keyWord = keyWordIndex(words);

  const picture = media(primary);
  const bright = !picture && CARDS[primary?.cardId ?? "headline"].bright === true;
  const style = captionStyle(theme, bright);
  const text = parseCardText(scene.textOverlay);
  const data: PageData = {
    camera: cameraFor(scene, index),
    durationMs,
    card: picture ? (text.title ? { id: "caption", text } : null) : { id: primary?.cardId ?? "headline", text },
    card2: secondary?.cardId ? { id: secondary.cardId, text } : null,
    theme,
    brandName: brand.name,
    hitAt: words[keyWord] ? words[keyWord].startMs / 1000 : null,
    safeBottom: words.length > 0 ? captionReserve(style) : EMPTY_CAPTION_RESERVE,
    caption:
      words.length > 0
        ? { words, chunks: chunkCaptionWords(words), keyWord, style, font: theme.fontCaption, accent: theme.accent }
        : null,
  };

  // With a picture behind it, the text stays still while the camera moves the picture.
  const cardLayer = `<div id="card" class="fill"></div>`;
  const inset =
    scene.composition === "PIP"
      ? "border:4px solid #ffffff;border-radius:24px;box-shadow:0 14px 40px rgba(0,0,0,0.5);"
      : scene.composition === "OVERLAY"
        ? `opacity:${scene.splitConfig?.alpha ?? 0.45};mix-blend-mode:screen;`
        : "";
  const layers = [
    `<div class="slot" style="${place(primaryBounds)}z-index:1;"><div id="camera" class="fill">${picture || cardLayer}</div></div>`,
    secondaryBounds && secondary
      ? `<div class="slot" style="${place(secondaryBounds)}z-index:2;${inset}">${media(secondary) || '<div id="card2" class="fill"></div>'}</div>`
      : "",
    scene.composition === "SPLIT-VIEW" && secondaryBounds && scene.splitConfig?.divider !== false
      ? divider(scene, primaryBounds, secondaryBounds, brand)
      : "",
    picture ? `<div class="slot" style="${place(FULL)}z-index:5;">${cardLayer}</div>` : "",
    picture ? `<div class="fill shade" style="z-index:6;"></div>` : "",
    brand.branding.header
      ? `<div style="position:absolute;z-index:7;left:0;right:0;top:130px;text-align:center;font:700 40px '${theme.fontBody}';letter-spacing:0.04em;opacity:0.85;color:${bright ? theme.ink : "#ffffff"};${picture ? "text-shadow:0 2px 14px rgba(0,0,0,0.55);" : ""}">${esc(brand.branding.header)}</div>`
      : "",
    `<div id="caption" class="fill" style="z-index:8;"></div>`,
  ];

  const pageFunctions = [...EASING_FUNCTIONS, cameraAt, drawCaption, createCardKit, runStage]
    .map((fn) => `const ${fn.name} = ${fn.toString()};`)
    .join("\n");
  const used = [data.card?.id, data.card2?.id].filter((id): id is CardId => id !== undefined);
  const draw = used.map((id) => `${JSON.stringify(id)}: ${CARDS[id].draw.toString()}`).join(",\n");

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces()}
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body, #stage { width: ${STAGE_WIDTH}px; height: ${STAGE_HEIGHT}px; overflow: hidden; background: ${theme.ink}; }
#stage { position: relative; }
.slot { position: absolute; overflow: hidden; }
.fill { position: absolute; inset: 0; }
#camera { will-change: transform; }
.media { width: 100%; height: 100%; object-fit: cover; display: block; }
.shade { background: radial-gradient(ellipse at 50% 42%, rgba(0,0,0,0) 60%, rgba(0,0,0,0.22) 100%); }
</style></head><body><div id="stage">
${layers.filter(Boolean).join("\n")}
</div><script>
// The TypeScript loader wraps functions in this helper, so the page needs one too.
const __name = (fn) => fn;
${pageFunctions}
window.stage = runStage(${inline(data)}, {${draw}}, createCardKit());
</script></body></html>`;
}
