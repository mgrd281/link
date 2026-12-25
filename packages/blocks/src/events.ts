import { bookingView } from "./booking";
import { blockActive, selfTitle } from "./project";
import type { Block, BlockOf } from "./schema";

/**
 * Past events leave the page by themselves (ADR 0097): when a show has ended, and which blocks a visitor sees now.
 * One rule for every rendering of a page (creator pages, examples, prototypes, the dashboard's preview and its
 * markings), so the server, any browser and SQL (`public.event_day_end`) agree to the millisecond on every typed show.
 *
 * A show has ended once its day is over everywhere on Earth: at the end of that day in UTC−12 ("Anywhere on Earth"),
 * which is 12:00 UTC on the next day. Its clock time is ignored (without the venue's time zone it names no instant)
 * and no zone is guessed from the city. Everything here is arithmetic on absolute instants: no local-time API, so no
 * result depends on the time zone of the server or the browser.
 *
 * One exception lives elsewhere: a show synced from a ticket provider that names its venue's time zone leaves earlier,
 * at the end of its day there (`feedShowEnd` in ./event-feeds, ADR 0104), never later than `eventDayEnd`. That rule
 * reads the zone's data, so a browser and the server (ICU) and SQL (Postgres) agree on it only as far as their time-zone
 * data agree. It is not here because this module is on the dashboard's first load and that one is not.
 *
 * Nothing here imports Zod (the schema types are type-only), so creator pages can use it (`@linkyo/blocks/events`)
 * without the schemas in their JavaScript. It is published as that subpath only, never from the package's index.
 */

type Show = BlockOf<"events">["items"][number];
type Header = BlockOf<"header">;

const HOUR_MS = 3_600_000;

/** A day as the schema stores it: YYYY-MM-DD with a four-digit year and two-digit month and day. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Hours from a day's UTC midnight until that day has ended everywhere on Earth (end of day in UTC−12).
 * Mirrored in SQL by public.event_day_end (a test reads the migration).
 */
export const EVENT_END_HOURS = 36;

/** The instant (ms) a show's day is over everywhere; null for anything that is not a real YYYY-MM-DD day. */
export function eventDayEnd(day: string): number | null {
  if (!DAY.test(day)) return null;
  const start = Date.parse(`${day}T00:00:00Z`);
  // A 30 February may parse, rolled over into March: only a day that reads back as itself is real.
  if (Number.isNaN(start) || new Date(start).toISOString().slice(0, 10) !== day) return null;
  return start + EVENT_END_HOURS * HOUR_MS;
}

/** Whether a show has ended at `now` (default: the current time). Not a real day: false. */
export function eventEnded(show: Pick<Show, "date">, now: Date = new Date()): boolean {
  const end = eventDayEnd(show.date);
  return end !== null && now.getTime() >= end;
}

/**
 * The earliest day that has not ended at `now`, as YYYY-MM-DD: the UTC date of now − 12 h. Every real day from it on
 * has not ended; every day before it has.
 */
export function firstOpenDay(now: Date = new Date()): string {
  return new Date(now.getTime() - (EVENT_END_HOURS - 24) * HOUR_MS).toISOString().slice(0, 10);
}

/** The shows that have not ended, in their stored order. */
export function upcomingShows<T extends Pick<Show, "date">>(shows: readonly T[], now: Date = new Date()): T[] {
  return shows.filter((show) => !eventEnded(show, now));
}

/** How many shows have ended. */
export function endedShowCount(shows: readonly Pick<Show, "date">[], now: Date = new Date()): number {
  return shows.filter((show) => eventEnded(show, now)).length;
}

/**
 * An events block with only its upcoming shows: the same object when none ended, a copy otherwise, and null when
 * none is left. Every other block is returned as it is.
 */
export function withUpcomingShows(block: Block, now: Date = new Date()): Block | null {
  if (block.type !== "events") return block;
  const items = upcomingShows(block.items, now);
  if (items.length === 0) return null;
  return items.length === block.items.length ? block : { ...block, items };
}

/**
 * A header's own section action is drawn under its section (ADR 0094), so that section is never empty. Mirrors
 * `drawnAction` (apps/web/src/features/directions/poster/sections.ts): words and address both non-empty.
 */
const hasAction = (header: Header): boolean =>
  header.action !== undefined && header.action.label.trim() !== "" && header.action.url.trim() !== "";

/**
 * The blocks a visitor sees now: switched on and inside their schedule (blockActive), every events block trimmed to
 * its upcoming shows and left out when none is left, a booking block left out unless `withBookingOffer` gave it
 * something to draw (ADR 0110 §7), and a header left out when its section held nothing but blocks that were left out
 * that way and the header has no section action of its own. A header its owner left empty
 * stays. Idempotent: applying it twice gives the same list.
 *
 * Sections end where the Poster's grouping (`groupSections`, apps/web/src/features/directions/poster/sections.ts)
 * ends them: at the next header, at a block with its own title, and at the contact band. Social icons live in the
 * hero and belong to no section.
 */
export function blocksShownNow(blocks: readonly Block[], now: Date = new Date()): Block[] {
  const shown: Block[] = [];
  // The open header's section: where the header stands in `shown`, how many blocks under it stay, how many left.
  let section: { at: number; kept: number; gone: number } | null = null;
  const close = (): void => {
    if (section !== null && section.gone > 0 && section.kept === 0) shown.splice(section.at, 1);
    section = null;
  };
  for (const block of blocks) {
    if (!blockActive(block, now)) continue;
    if (block.type === "header") {
      close();
      section = { at: shown.length, kept: hasAction(block) ? 1 : 0, gone: 0 };
      shown.push(block);
      continue;
    }
    if (block.type === "socials") {
      shown.push(block);
      continue;
    }
    if (selfTitle(block) !== null || block.type === "contact") close();
    // A booking block draws only what `withBookingOffer` (./booking-merge) computed for it from the live offer; without that
    // it is gone like an events block without a show, and its section title with it.
    const trimmed = block.type === "booking" ? (bookingView(block) === null ? null : block) : withUpcomingShows(block, now);
    if (trimmed === null) {
      if (section) section.gone += 1;
      continue;
    }
    if (section) section.kept += 1;
    shown.push(trimmed);
  }
  close();
  return shown;
}
