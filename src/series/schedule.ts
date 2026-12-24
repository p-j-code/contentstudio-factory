// When a series posts. All times are India time, which has no daylight saving, so a fixed offset is
// correct all year.
import type { Series } from "../types.ts";

const IST_OFFSET_MS = 5.5 * 3_600_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60_000;

export interface Slot {
  /** When the piece is made. */
  generateAt: Date;
  /** When it should be published. */
  postAt: Date;
}

type Timing = Pick<Series, "cadence" | "postHourIST" | "generationLeadMinutes">;

const matches = (cadence: Series["cadence"], weekday: number): boolean =>
  cadence === "daily" || (cadence === "weekdays" ? weekday >= 1 && weekday <= 5 : weekday === 1);

/** The first slot whose work starts after `from`. Weekly series post on Mondays. */
export function nextSlot({ cadence, postHourIST, generationLeadMinutes }: Timing, from: Date): Slot {
  const lead = generationLeadMinutes * MINUTE_MS;
  const earliest = from.getTime() + lead + IST_OFFSET_MS;
  // Dates in India time, held in UTC fields.
  let post = Math.floor(earliest / DAY_MS) * DAY_MS + postHourIST * HOUR_MS;
  while (post <= earliest || !matches(cadence, new Date(post).getUTCDay())) post += DAY_MS;
  const postAt = new Date(post - IST_OFFSET_MS);
  return { generateAt: new Date(postAt.getTime() - lead), postAt };
}

/** The slot that is planned next. A run by hand takes it, so the piece is made early and not twice. */
export function plannedSlot(series: Timing & Pick<Series, "nextRunAt">, now: Date): Slot {
  const generateAt = new Date(series.nextRunAt ?? NaN);
  if (!(generateAt > now)) return nextSlot(series, now);
  return { generateAt, postAt: new Date(generateAt.getTime() + series.generationLeadMinutes * MINUTE_MS) };
}
