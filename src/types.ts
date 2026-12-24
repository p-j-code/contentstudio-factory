// The shared data model. Two objects carry everything: a Piece (one post on its way through the
// pipeline) and a Brand (how that post should look and sound).
import type { CardId } from "./render/cards/index.ts";

export const FORMATS = ["REEL", "CAROUSEL", "STORY"] as const;
export type Format = (typeof FORMATS)[number];

/**
 * How far a piece may go without a person.
 *   DRAFT   render it, never hand it over
 *   REVIEW  stop after the quality checks until someone approves
 *   SILENT  run to the end
 */
export const AUTONOMIES = ["DRAFT", "REVIEW", "SILENT"] as const;
export type Autonomy = (typeof AUTONOMIES)[number];

/** Language of the written copy. `hinglish` is Hindi and English mixed, in Latin script. */
export type ContentLanguage = "en" | "hi" | "hinglish";

export type PieceStatus =
  | "queued"
  | "briefed"
  | "derived"
  | "assets_ready"
  | "audio_ready"
  | "thumb_ready"
  | "captioned"
  | "qa_pass"
  | "qa_fail"
  | "approved"
  | "rendered"
  | "posted"
  | "error"
  | "cancelled";

/** The pipeline steps in order. `done` is the resting place, not a step that runs. */
export const STEPS = [
  "brief",
  "derive",
  "assets",
  "audio",
  "thumbnail",
  "captions",
  "qa",
  "render",
  "post",
] as const;
export type Step = (typeof STEPS)[number];

// ── Scenes (reels and stories) ─────────────────────────────────────────────

export type SourceType = "CARD" | "STOCK-IMAGE" | "STOCK-VIDEO" | "AI-IMAGE";

/** One thing to show in a scene. The deriver writes the wish; the resolver fills in the file. */
export interface SceneSource {
  slot: "primary" | "secondary";
  type: SourceType;
  /** `card:<id>` for a card, otherwise a search phrase or an image prompt. */
  assetDetails?: string;
  cardId?: CardId;
  imagePath?: string;
  videoPath?: string;
}

export type Composition = "SOLO" | "PIP" | "OVERLAY" | "SPLIT-VIEW";

export interface SplitConfig {
  ratio?: "50/50" | "60/40" | "70/30";
  orientation?: "horizontal" | "vertical";
  primary?: "left" | "right" | "top" | "bottom";
  position?: "top-left" | "top-right";
  size?: "small" | "medium" | "large";
  alpha?: number;
  divider?: boolean;
  badge?: string;
}

export interface CaptionWord {
  word: string;
  startMs: number;
  endMs: number;
}

export interface Scene {
  scene: number;
  durationMs?: number;
  description?: string;
  composition: Composition;
  sources: SceneSource[];
  splitConfig?: SplitConfig;
  /** Text on the card. Its shape depends on the card, see `src/render/cards/data.ts`. */
  textOverlay?: string;
  transition?: string;
  /** The exact words of the voiceover. */
  audioSync?: string;
  /** Word timings for the burned-in caption, relative to the start of the scene. */
  captionWords?: CaptionWord[];
}

/** Used wherever a scene has no measured duration, so sound and picture agree on its length. */
export const DEFAULT_SCENE_MS = 3000;

// ── Carousels ───────────────────────────────────────────────────────────────

export const CARD_LAYOUTS = [
  "centered",
  "image-top",
  "image-bg",
  "full-quote",
  "stat-hero",
  "list-numbered",
  "before-after",
  "data-panel",
] as const;
export type CardLayout = (typeof CARD_LAYOUTS)[number];

export interface Card {
  layout: CardLayout;
  headline?: string;
  body?: string;
  altText?: string;
  /** Search phrase for the image layouts. */
  imageQuery?: string;
  imagePath?: string;
}

/** Reels and stories are both made of scenes; a carousel is made of cards. */
export type Content = { scenes: Scene[] } | { cards: Card[] };

export const scenesOf = (content: Content | undefined): Scene[] =>
  content && "scenes" in content ? content.scenes : [];
export const cardsOf = (content: Content | undefined): Card[] =>
  content && "cards" in content ? content.cards : [];

// ── Everything around the content ───────────────────────────────────────────

export interface Brief {
  topic: string;
  pillar?: string;
  angle?: string;
}

export interface AssetRef {
  /** Scene or card number, from 1. */
  index: number;
  kind: SourceType;
  source: string;
  file?: string;
}

export interface VoiceClip {
  /** Index of the scene, from 0. */
  index: number;
  file: string;
  durationMs: number;
}
export interface VoiceTrack {
  provider: string;
  voiceId: string;
  clips: VoiceClip[];
}

export interface SoundEffect {
  file: string;
  volume: number;
  offsetMs: number;
}
export interface MusicBed {
  id: string;
  file: string;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
  /** Start this far into the file, so that a bar starts exactly where the hook lands. */
  trimMs: number;
}
/** What to play and when, relative to the start of the piece. */
export interface AudioMix {
  totalMs: number;
  voice: { file: string; offsetMs: number; durationMs: number }[];
  effects: SoundEffect[];
  music?: MusicBed;
}

export type CaptionKey =
  | "instagram"
  | "facebook"
  | "linkedin"
  | "youtube_title"
  | "youtube_description"
  | "telegram";
export interface PlatformCaption {
  platform: CaptionKey;
  text: string;
  hashtags?: string[];
}
export interface Captions {
  text: string;
  hashtags: string[];
  perPlatform: PlatformCaption[];
}

export const PLATFORMS = ["ig", "fb", "linkedin", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];
/**
 * Where a piece should be published. `accountRef` is a name that the poster knows, never a token.
 * Without a target the poster uses its own defaults for the format.
 */
export interface PublishTarget {
  platforms: Platform[];
  accountRef?: string;
}

export interface QaResult {
  pass: boolean;
  /** Reasons to stop. */
  issues: string[];
  /** Worth reading, but not a reason to stop. */
  warnings: string[];
}

export type OutputKind = "reel" | "story" | "card" | "thumbnail";
export interface OutputFile {
  kind: OutputKind;
  file: string;
}

/** Which model answered, per step. Prompts and answers are deliberately not stored. */
export interface AiUsage {
  step: string;
  provider: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export interface Piece {
  id: string;
  /** Upsert key in the outreach agent. Equal to `id`, and never changes. */
  contentId: string;
  /** Goes into every caption as `ref:<ctaToken>`, so a message can be traced back to this post. */
  ctaToken: string;
  brandId: string;
  format: Format;
  topic: string;
  brief: Brief;
  autonomy: Autonomy;
  seriesId?: string;
  ideaId?: string;
  /** When to publish, for pieces prepared ahead of time. */
  postAt?: string;
  /** Copied from the brand when the piece is created, so a later edit cannot reroute it. */
  publish?: PublishTarget;
  status: PieceStatus;
  currentStep: Step | "done";
  content?: Content;
  assets: AssetRef[];
  voice?: VoiceTrack;
  audioMix?: AudioMix;
  thumbnail?: string;
  captions?: Captions;
  qa?: QaResult;
  outputs: OutputFile[];
  shippedZip?: string;
  aiUsage: AiUsage[];
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Series {
  id: string;
  brandId: string;
  name: string;
  pillar: string;
  cadence: Cadence;
  /** Formats in rotation, one per run. */
  formatPlan: Format[];
  topicSource: "pillar-auto" | "list";
  topicList: string[];
  topicMode: "rotate" | "repeat";
  autonomy: Autonomy;
  /** Hour of the day, India time, at which a post goes out. */
  postHourIST: number;
  /** How long before that hour the piece is made. */
  generationLeadMinutes: number;
  usedTopics: string[];
  runCount: number;
  paused: boolean;
  nextRunAt?: string;
  createdAt: string;
}

export const CADENCES = ["daily", "weekdays", "weekly"] as const;
export type Cadence = (typeof CADENCES)[number];

export interface IdeaCandidate {
  id: string;
  brandId: string;
  batchId: string;
  topic: string;
  pillar?: string;
  angle?: string;
  format: Format;
  /** 0 to 100, from the wording alone. A sorting aid, not a prediction. */
  hookScore: number;
  createdAt: string;
}

// ── Brand ───────────────────────────────────────────────────────────────────

export interface BrandTheme {
  primary: string;
  accent: string;
  /** Dark text and dark surfaces. */
  ink: string;
  /** Light text and light surfaces. */
  paper: string;
  fontHead: string;
  fontBody: string;
  fontCaption: string;
  captionStyle: "bold" | "pill" | "minimal";
  /** Added to image searches, so that results stay on topic. */
  imageHint?: string;
}

export interface Brand {
  id: string;
  name: string;
  industry?: string;
  language: ContentLanguage;
  persona: {
    description?: string;
    audience?: string;
    positioning?: string;
    ctaGuidance?: string;
  };
  pillars: string[];
  hashtags: string[];
  theme: BrandTheme;
  branding: { header?: string; footer?: string };
  voice: { voiceId: string; byLanguage?: Partial<Record<"en" | "hi", string>> };
  /** Tag of the music bed, see `src/audio/music.ts`. */
  music?: string;
  publish?: PublishTarget;
}
