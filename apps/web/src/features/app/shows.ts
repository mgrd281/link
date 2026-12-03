import { blockActive, type Block, type BlockOf } from "@linkyo/blocks";
import { blocksShownNow, endedShowCount, eventDayEnd, eventEnded, upcomingShows } from "@linkyo/blocks/events";
import { MAX_EVENT_DATES } from "@linkyo/blocks/rules";

/**
 * The dashboard's side of "past events leave the page by themselves" (ADR 0097): what the Page list and the events
 * sheet say about shows that have ended. The rule itself (a show has ended once its day is over everywhere on Earth)
 * is `@linkyo/blocks/events`, shared with every rendering of a page; these helpers only read it for the editor.
 *
 * Everything but `leavesSoon` is arithmetic on absolute instants. `leavesSoon` reads the browser's own calendar on
 * purpose: the dashboard renders only in the browser (AppGate), so the local zone is the creator's.
 */

/** A show as the events block stores it. */
export type Show = BlockOf<"events">["items"][number];

/** How many of an events block's shows have ended, and whether that is every one of them. */
export interface ShowsState {
  ended: number;
  all: boolean;
}

/** The Page list's mark for an events block: null when the block is no events block or none of its shows ended. */
export function showsState(block: Block, now: Date): ShowsState | null {
  if (block.type !== "events") return null;
  const ended = endedShowCount(block.items, now);
  return ended === 0 ? null : { ended, all: ended === block.items.length };
}

/** The shows that have not ended, in their order. A show without a real date has not ended, so it stays. */
export function withoutEndedShows<T extends { date: string }>(items: readonly T[], now: Date): T[] {
  return upcomingShows(items, now);
}

/**
 * "Remove past shows" in the events sheet: the shows that stay (a show without a real date has not ended, so it stays
 * too) and how many go. Null when none has ended, and when every one has: a block keeps at least one show, and the
 * sheet's own Remove deletes the block.
 */
export function pastShowsRemoval<T extends { date: string }>(items: readonly T[], now: Date): { items: T[]; removed: number } | null {
  const kept = withoutEndedShows(items, now);
  const removed = items.length - kept.length;
  return removed === 0 || kept.length === 0 ? null : { items: kept, removed };
}

/**
 * A past show copied as a new one: same name, city, venue, time and picture, but no date and no ticket link (the old
 * ticket page must not go out under a new date), and on sale again.
 */
export function reusedShow(item: Show): Show {
  return { ...item, date: "", url: "", status: "onsale" };
}

/** "Copy as a new show" is offered while the block has room for one more show (ADR 0096's cap, like "Add show"). */
export function canCopyShow(count: number): boolean {
  return count < MAX_EVENT_DATES;
}

/** The shows with a copy of `item` (`reusedShow`) at the end; null once the block is full. */
export function withShowCopy(items: readonly Show[], item: Show): Show[] | null {
  return canCopyShow(items.length) ? [...items, reusedShow(item)] : null;
}

/**
 * The headers that are switched on and inside their schedule, yet not on the page right now: everything under them
 * was shows that have ended (`blocksShownNow`). A header with its own section action stays on the page, so it is never
 * listed. With `dropNewsletters` (a real account, whose public page leaves e-mail sign-ups out, as `filterPublic`
 * does) newsletter blocks are left out first, so the mark matches what visitors get. Header ids.
 */
export function headersOffPage(blocks: readonly Block[], now: Date, options: { dropNewsletters: boolean }): ReadonlySet<string> {
  const considered = options.dropNewsletters ? blocks.filter((block) => block.type !== "newsletter") : blocks;
  // A header comes back as the very object it was, so identity tells which ones stayed.
  const shown = new Set<Block>(blocksShownNow(considered, now));
  const off = new Set<string>();
  for (const block of considered) if (block.type === "header" && blockActive(block, now) && !shown.has(block)) off.add(block.id);
  return off;
}

const two = (value: number): string => String(value).padStart(2, "0");

/** The browser's calendar day of an instant, as YYYY-MM-DD. */
const localDay = (at: Date): string => `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

/**
 * For a show whose day is already over on the browser's calendar but not yet everywhere on Earth: when it leaves the
 * page (`end`, ms) and whether that falls on the browser's `today` or `tomorrow` (zones east of UTC+12). Null for a show
 * dated today or later, for one that has ended, and for anything that is not a real day.
 */
export function leavesSoon(show: { date: string }, now: Date): { end: number; day: "today" | "tomorrow" } | null {
  const end = eventDayEnd(show.date);
  if (end === null || now.getTime() >= end) return null;
  const today = localDay(now);
  // YYYY-MM-DD strings sort as days do.
  if (show.date >= today) return null;
  return { end, day: localDay(new Date(end)) === today ? "today" : "tomorrow" };
}

/**
 * What the events sheet says under a show's date field, at most one thing: the field's error wins (the field shows it);
 * then, for a show that has ended, that its date has passed (`datePast`); then, for a show whose day is over on the
 * browser's calendar but not yet everywhere, when it leaves the page (`dateLeavesAt`, from `leavesSoon`).
 */
export type ShowDateHint = { key: "datePast" } | { key: "dateLeavesAt"; end: number; day: "today" | "tomorrow" } | null;

export function showDateHint(show: { date: string }, now: Date, error: string | undefined): ShowDateHint {
  if (error) return null;
  if (eventEnded(show, now)) return { key: "datePast" };
  const soon = leavesSoon(show, now);
  return soon ? { key: "dateLeavesAt", ...soon } : null;
}
