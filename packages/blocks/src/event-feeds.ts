import { detectLink } from "./detect";
import { EVENT_END_HOURS, eventDayEnd, upcomingShows } from "./events";
import type { MergedSource } from "./feed-source";
import { blockActive } from "./project";
import { EVENT_FEED_HIDDEN_MAX, EVENT_FEED_ID, EVENT_FEED_NAME_MAX, MAX_EVENT_DATES, type EventFeedProvider } from "./rules";
import type { Block, BlockOf, EventFeedRef, Page } from "./schema";

/**
 * Tour dates from ticket providers (ADR 0104): how a connected artist's shows join an events block's own shows. One
 * merge for every place that shows a page (creator pages on the server, the dashboard's preview and its events sheet).
 * The shows live in public.event_feeds and never in the page document; the block only names the feed
 * (`feed: { provider, id, name, hidden? }`). A synced show leaves at the end of its day at the venue, in the zone the
 * provider names (feedShowEnd); own shows, and synced ones without a zone, keep ADR 0097's 36 hours (./events).
 *
 * Nothing here imports Zod (the schema types are type-only). It is published as the subpath
 * `@linkyo/blocks/event-feeds` only, never from the package's index, so no other import of `@linkyo/blocks` carries it.
 */

type Events = BlockOf<"events">;
type Show = Events["items"][number];

/** A show as a provider lists it (the type of feedShowSchema, written out so this file needs no Zod). */
export interface FeedShow {
  id: string;
  date: string;
  time?: string | undefined;
  timezone?: string | undefined;
  name?: string | undefined;
  city: string;
  venue: string;
  country?: string | undefined;
  url: string;
  status: Show["status"];
  /**
   * The provider's own word for a show it still lists, when that is one Linkyo passes on (ADR 0104, follow-up "An
   * offsale state"): "offsale" (listed as not on sale when last checked: the page links to the show without promising
   * tickets) or "rescheduled" (moved; the date is the new one, and the page changes nothing). Absent for every other
   * show. It never reaches a page as a status: `status` stays "onsale" (asItem).
   */
  providerStatus?: "offsale" | "rescheduled" | undefined;
}

/** An events item as the merge answers it: a stored item, or a synced show whose `source` may carry `offsale`. */
export type MergedShow = Omit<Show, "source"> & { source?: MergedSource | undefined };

/** One connected artist's upcoming shows, as public_event_feeds() and GET /api/event-feeds answer them. */
export interface EventFeed {
  provider: EventFeedProvider;
  id: string;
  items: readonly FeedShow[];
  total: number | null;
  syncedAt: string | null;
}

/**
 * What the editor shows of a feed: the synced shows the page shows, those the owner hid, those that duplicate an own
 * show (the own one is shown), and how many of the rest fell past the page's cap (MAX_EVENT_DATES). A synced show that
 * has ended at its venue (feedShowEnded) is in none of them. `ownDates` (only when there is one) names, by synced show
 * id, the day of the own show a duplicate matched by its ticket address when no own show with that address is on the
 * synced show's day: the owner's entry still has the old date of a show the provider moved.
 */
export interface FeedView {
  shown: FeedShow[];
  hidden: FeedShow[];
  duplicates: FeedShow[];
  capped: number;
  ownDates?: ReadonlyMap<string, string> | undefined;
}

export { feedKey, hasFeedBlock } from "./rules";
// The render-only mark and the stored-source strip live in ./feed-source (a subpath of their own), so drawing code that
// needs only them does not carry the merge.
export { promisesTickets, withoutStoredSources, type MergedSource } from "./feed-source";

// ─── When a synced show has ended (ADR 0104, follow-up "A show's own time zone") ─────────────────

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Hours from a day's UTC midnight until that day has ended in the earliest zone on Earth (UTC+14, Pacific/Kiritimati):
 * no synced show ends before them, as none ends after EVENT_END_HOURS (the end of the day in UTC−12, ADR 0097).
 * Mirrored in SQL: public.feed_show_end clamps to `interval '26 hours'` before event_day_end (EVENT_END_HOURS − this),
 * and public.feeds_turn_between asks the days between `interval '36 hours'` and `interval '10 hours'` before its window
 * (apps/web/src/features/creator/feed-end-sql.test.ts reads the newest migration that defines each).
 */
export const EARLIEST_END_HOURS = 10;

/**
 * The shape of a venue's time zone the end rule trusts: an IANA name with an area and at most two more parts
 * ("Europe/Berlin", "America/Argentina/Buenos_Aires", "America/Port-au-Prince"), or a whole-hour offset as tzdata names
 * it (Etc/GMT+0 to Etc/GMT+12, Etc/GMT-0 to Etc/GMT-14). No digit anywhere else, so Postgres never reads a name as a
 * POSIX offset string ("Foo/ABC+15"), and no name without a slash, which Intl and Postgres read differently ("PST":
 * Los Angeles with its summer time in Intl, a fixed UTC−8 in Postgres). One text that is both a JavaScript and a POSIX
 * regular expression: public.feed_show_end holds it as it is (feed-end-sql.test.ts compares).
 */
export const VENUE_ZONE_PATTERN = String.raw`^(Etc/GMT(\+(1[0-2]|[0-9])|-(1[0-4]|[0-9]))|[A-Za-z_]+(/[A-Za-z_-]+){1,2})$`;
const VENUE_ZONE = new RegExp(VENUE_ZONE_PATTERN);
/** The longest zone name a show may carry (feedShowSchema's limit; public.feed_show_end checks the same). */
const ZONE_MAX = 64;

/**
 * One formatter per zone, null for a zone this runtime does not know. Pinned to en-US with Latin digits, the Gregorian
 * calendar and the hours 0–23, because the parts are read as numbers: a browser in Arabic or Persian would otherwise
 * give Arabic-Indic digits or a Persian year. Zones come from stored shows, so the map stays small; it is emptied should
 * it ever pass a few hundred names.
 */
const formats = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormat(zone: string): Intl.DateTimeFormat | null {
  const known = formats.get(zone);
  if (known !== undefined) return known;
  let format: Intl.DateTimeFormat | null;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    format = null;
  }
  if (formats.size >= 512) formats.clear();
  formats.set(zone, format);
  return format;
}

/**
 * The zone's offset from UTC at the instant `at` (ms, east of Greenwich positive), read from its wall clock. NaN when
 * the parts do not read as numbers. formatToParts, not the `longOffset` name, which Safari knows only from 15.4.
 */
function offsetAt(at: number, format: Intl.DateTimeFormat): number {
  const parts = format.formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((candidate) => candidate.type === type)?.value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") % 24, part("minute"), part("second"));
  return wall - Math.floor(at / 1000) * 1000;
}

/**
 * The instant the zone's clock shows `wall` (a wall-clock time written as if it were UTC), resolved as Postgres's
 * `timestamp AT TIME ZONE` resolves it, so both sides agree: a time the clock skips takes the offset before the change
 * (the moment of the change, for a skipped midnight); a time it shows twice is the later instant.
 */
function wallToInstant(wall: number, format: Intl.DateTimeFormat): number {
  const before = offsetAt(wall - DAY_MS, format);
  const after = offsetAt(wall + DAY_MS, format);
  const fits = [wall - before, wall - after].filter((at) => at + offsetAt(at, format) === wall);
  return fits.length > 0 ? Math.max(...fits) : wall - before;
}

/** The zone when the end rule trusts it: a string of VENUE_ZONE_PATTERN's shape, at most 64 characters, that this runtime knows; else null. */
export function venueZone(zone: string | undefined): string | null {
  return typeof zone === "string" && zone.length <= ZONE_MAX && VENUE_ZONE.test(zone) && zoneFormat(zone) !== null ? zone : null;
}

/**
 * Local midnight after `day` in `zone` (ms), unclamped: when the day is over at the venue. Null for anything that is
 * not a real YYYY-MM-DD day, a zone the rule does not trust (venueZone), and a result that is not a number.
 */
export function venueDayEnd(day: string, zone: string | undefined): number | null {
  const latest = eventDayEnd(day);
  const trusted = venueZone(zone);
  const format = trusted === null ? null : zoneFormat(trusted);
  if (latest === null || format === null) return null;
  // The day after `day`, at 00:00 on the venue's clock: 12 hours before the 36-hour end, written as UTC.
  const end = wallToInstant(latest - (EVENT_END_HOURS - 24) * HOUR_MS, format);
  return Number.isFinite(end) ? end : null;
}

/**
 * The instant (ms) a synced show has ended: at the end of its day at the venue (venueDayEnd), never later than ADR
 * 0097's end (eventDayEnd, the end of the day in UTC−12) and never earlier than EARLIEST_END_HOURS after the day's UTC
 * midnight (the end of the day in UTC+14). Without a zone the rule trusts, or when the zone's clock cannot be read:
 * eventDayEnd, the 36 hours of a typed show. Null for anything that is not a real YYYY-MM-DD day. Mirrored by
 * public.feed_show_end. Every input but the zone's data is arithmetic on instants, so the host's own time zone and
 * language never change the result; the zone's data does: a browser whose time-zone data is older or newer than the
 * server's may differ by a rule change (about an hour) in the dashboard's preview, never on the page visitors get.
 */
export function feedShowEnd(show: Pick<FeedShow, "date" | "timezone">): number | null {
  const latest = eventDayEnd(show.date);
  if (latest === null) return null;
  const local = venueDayEnd(show.date, show.timezone);
  if (local === null) return latest;
  return Math.max(latest - (EVENT_END_HOURS - EARLIEST_END_HOURS) * HOUR_MS, Math.min(latest, local));
}

/** Whether a synced show has ended at `now` (default: the current time), by feedShowEnd. Not a real day: false. */
export function feedShowEnded(show: Pick<FeedShow, "date" | "timezone">, now: Date = new Date()): boolean {
  const end = feedShowEnd(show);
  return end !== null && now.getTime() >= end;
}

// ─── The merge ─────────────────────────────────────────────────────────────────────────────────

interface FeedId {
  provider: string;
  id: string;
}

const names = (ref: FeedId | undefined, feed: FeedId): boolean => ref?.provider === feed.provider && ref.id === feed.id;

/** The feeds a page's events blocks name, each once, in page order. Mirrored by public.page_names_feed. */
export function namedFeeds(blocks: readonly Block[]): { provider: EventFeedProvider; id: string }[] {
  const seen = new Set<string>();
  const feeds: { provider: EventFeedProvider; id: string }[] = [];
  for (const block of blocks) {
    if (block.type !== "events" || block.feed === undefined) continue;
    const key = `${block.feed.provider}:${block.feed.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    feeds.push({ provider: block.feed.provider, id: block.feed.id });
  }
  return feeds;
}

/**
 * The id of the first events block that names this feed and is shown (switched on and inside its schedule at `now`),
 * in page order, or null. Only that block shows the feed's dates, so a visitor never sees a synced date twice (a
 * duplicated block, a pasted copy). A block that is not shown never holds the feed: the next one that is does, as on
 * the public page, whose hidden blocks never reach the merge.
 */
export function feedHolder(blocks: readonly Block[], feed: FeedId, now: Date = new Date()): string | null {
  return blocks.find((block) => block.type === "events" && names(block.feed, feed) && blockActive(block, now))?.id ?? null;
}

/** Case, accents and spacing folded: "München" and " munchen" are one city. */
const fold = (value: string): string =>
  value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss").replace(/\s+/g, " ").trim();

/** A ticket address as two links to one show share it: host without "www.", path without a trailing slash, no query or hash. */
function address(value: string): string | null {
  const raw = value.trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real day and a city: the other way two rows name one show. Null when either is missing. */
const dayAndCity = (show: Pick<Show, "date" | "city">): string | null => {
  const city = fold(show.city);
  return DAY.test(show.date) && city !== "" ? `${show.date}|${city}` : null;
};

/**
 * An own show and a synced one are the same show: the same ticket address (host without "www.", path without a
 * trailing slash, no query or hash), or the same day and the same city (case and accents folded).
 */
export function sameShow(own: Pick<Show, "date" | "city" | "url">, synced: Pick<FeedShow, "date" | "city" | "url">): boolean {
  const link = address(own.url);
  if (link !== null && link === address(synced.url)) return true;
  const day = dayAndCity(own);
  return day !== null && day === dayAndCity(synced);
}

const empty = (value: string | undefined): boolean => value === undefined || value.trim() === "";

/** A row with nothing in it: no date, city, venue or url (name and time empty or absent, no picture). */
export function isBlankShow(item: Show): boolean {
  return empty(item.date) && empty(item.city) && empty(item.venue) && empty(item.url) && empty(item.name) && empty(item.time) && item.image === undefined;
}

/** A row that holds only a pasted ticket address: nothing typed beside it. */
const onlyLink = (item: Show): boolean => !empty(item.url) && isBlankShow({ ...item, url: "" });

/** The block without blank rows, only while it has a feed (a block without a feed is returned as it is). */
export function withoutBlankShows(block: Events): Events {
  if (block.feed === undefined) return block;
  const items = block.items.filter((item) => !isBlankShow(item));
  return items.length === block.items.length ? block : { ...block, items };
}

/** A provider's artist name as the block stores it: trimmed and within EVENT_FEED_NAME_MAX (else the artist id). */
function storedName(name: string, id: string): string {
  // Never a lone half of a surrogate pair at the cut.
  const cut = name.trim().slice(0, EVENT_FEED_NAME_MAX).replace(/[\uD800-\uDBFF]$/, "").trim();
  return cut === "" ? id : cut;
}

/**
 * The draft change of a successful connect: sets `feed`, and drops own rows that are not shows: blank rows, the undated
 * row holding the pasted artist link (`hint.url`), and undated rows whose ticket address the feed lists (sameShow by
 * address). Rows with anything typed beside the address stay. Answers the block and how many pasted links were taken
 * over (for the status line). Connecting the feed the block already names keeps its hidden shows that the feed still
 * lists.
 */
export function afterConnect(block: Events, feed: EventFeed & { name: string }, hint?: { url: string }): { block: Events; takenOver: number } {
  const hinted = hint === undefined ? null : address(hint.url);
  const listed = new Set(feed.items.flatMap((show) => address(show.url) ?? []));
  let takenOver = 0;
  const items = block.items.filter((item) => {
    if (isBlankShow(item)) return false;
    if (!onlyLink(item)) return true;
    const link = address(item.url);
    if (link === null || (link !== hinted && !listed.has(link))) return true;
    takenOver += 1;
    return false;
  });
  // An empty id is no show id: nothing is added or removed, the list is only pruned.
  const hidden = names(block.feed, feed) ? prunedHidden(block.feed?.hidden, feed, { id: "", hide: false }) : undefined;
  const ref: EventFeedRef = { provider: feed.provider, id: feed.id, name: storedName(feed.name, feed.id), ...(hidden ? { hidden } : {}) };
  return { block: { ...block, feed: ref, items }, takenOver };
}

/**
 * `hidden` reduced to ids the feed still lists, with `id` added (`hide`) or removed; undefined when nothing is left.
 * Every write of `hidden` goes through here, so the list never outgrows the feed's own items (and EVENT_FEED_HIDDEN_MAX).
 */
export function prunedHidden(hidden: readonly string[] | undefined, feed: EventFeed, change: { id: string; hide: boolean }): string[] | undefined {
  const listed = new Set(feed.items.map((show) => show.id));
  const next = new Set((hidden ?? []).filter((id) => listed.has(id) && id !== change.id));
  if (change.hide && listed.has(change.id) && EVENT_FEED_ID.test(change.id)) next.add(change.id);
  // The newest change wins should the backstop ever cut.
  const ids = [...next].slice(-EVENT_FEED_HIDDEN_MAX);
  return ids.length > 0 ? ids : undefined;
}

/** A stored or merged row in visitors' order: date, then time (none first), and own before synced on a tie. */
interface Row {
  item: Show;
  synced: FeedShow | null;
}
const byTime = (a: Row, b: Row): number =>
  a.item.date < b.item.date ? -1 : a.item.date > b.item.date ? 1 : (a.item.time ?? "") < (b.item.time ?? "") ? -1 : (a.item.time ?? "") > (b.item.time ?? "") ? 1 : 0;

/**
 * A synced show as an item of the block: no id, time zone, country or provider status, and `source` saying where it
 * came from. Always on sale, whatever the feed says: a provider does not report what is left reliably, so a synced row
 * never says "few left" or "sold out" and always keeps its link (ADR 0104, spec §14 D4). A show the provider listed as
 * not on sale (`providerStatus: "offsale"`) adds `offsale: true` to `source`: the page keeps the row and its link but
 * drops the ticket promise (promisesTickets), and says nothing about stock or a sale date (ADR 0104, follow-up "An
 * offsale state"). "rescheduled" changes nothing here: the date is already the new one. This is the one way into a page.
 */
function asItem(show: FeedShow, provider: EventFeedProvider): MergedShow {
  return {
    date: show.date,
    city: show.city,
    venue: show.venue,
    url: show.url,
    status: "onsale",
    ...(show.name !== undefined ? { name: show.name } : {}),
    ...(show.time !== undefined ? { time: show.time } : {}),
    source: { provider, id: show.id, ...(show.providerStatus === "offsale" ? { offsale: true as const } : {}) },
  };
}

/** The block's own shows: every item no merge put there. */
const ownShows = (items: readonly Show[]): Show[] => items.filter((item) => item.source === undefined);

/**
 * The merge itself, shared by `withFeed` (the items) and `feedView` (the editor's view of the same). Own shows that ended
 * leave by ADR 0097's rule (upcomingShows: 36 hours), synced ones at the end of their day at the venue (feedShowEnded),
 * which is never later. A synced show that ended is left out before it is matched, so an own show on its day and in its
 * city stays (by its own rule) and is not marked as a duplicate of it.
 */
function merge(block: Events, feed: EventFeed, now: Date): { items: Show[]; view: FeedView } {
  const own = upcomingShows(ownShows(block.items), now);
  // Each own ticket address with the real days of the own shows that carry it (for FeedView.ownDates).
  const links = new Map<string, string[]>();
  for (const item of own) {
    const link = address(item.url);
    if (link !== null) links.set(link, [...(links.get(link) ?? []), ...(DAY.test(item.date) ? [item.date] : [])]);
  }
  const days = new Set(own.flatMap((item) => dayAndCity(item) ?? []));
  const ownDates = new Map<string, string>();
  const hidden = new Set(block.feed?.hidden ?? []);
  const view: FeedView = { shown: [], hidden: [], duplicates: [], capped: 0 };
  const seen = new Set<string>();
  const candidates: FeedShow[] = [];
  for (const show of feed.items) {
    // A synced show leaves at the end of its own day at the venue (feedShowEnded); own shows above keep ADR 0097's 36 h.
    if (seen.has(show.id) || feedShowEnded(show, now)) continue;
    seen.add(show.id);
    const link = address(show.url);
    const day = dayAndCity(show);
    const sameLink = link === null ? undefined : links.get(link);
    const sameDay = day !== null && days.has(day);
    if (sameLink !== undefined || sameDay) {
      view.duplicates.push(show);
      // Matched by address only, and no own show with it is on this day: the owner's entry has another date.
      const ownDay = sameLink?.[0];
      if (ownDay !== undefined && !sameDay && !sameLink?.includes(show.date)) ownDates.set(show.id, ownDay);
    } else if (hidden.has(show.id)) view.hidden.push(show);
    else candidates.push(show);
  }
  // A stable sort over own rows first keeps the owner's order among equals and puts an own show before a synced one.
  const rows: Row[] = [...own.map((item) => ({ item, synced: null })), ...candidates.map((show) => ({ item: asItem(show, feed.provider), synced: show }))].sort(byTime);
  const kept = rows.slice(0, MAX_EVENT_DATES);
  view.shown = kept.flatMap((row) => (row.synced ? [row.synced] : []));
  view.capped = candidates.length - view.shown.length;
  if (ownDates.size > 0) view.ownDates = ownDates;
  return { items: kept.map((row) => row.item), view };
}

/** What the editor shows of a feed (FeedView). Nothing when the feed is not given or is not the one the block names. */
export function feedView(block: Events, feed: EventFeed | undefined, now: Date = new Date()): FeedView {
  if (feed === undefined || !names(block.feed, feed)) return { shown: [], hidden: [], duplicates: [], capped: 0 };
  return merge(block, feed, now).view;
}

/**
 * The block as visitors see it. Without a feed: the block, own items unchanged and in their order. With a feed: own
 * upcoming shows (ADR 0097's 36 hours) plus the feed's shows that have not ended at their venue (feedShowEnded) and are
 * neither hidden nor duplicates, each synced one carrying
 * `source`, in date order (date, then time, own first on a tie), at most MAX_EVENT_DATES. A feed that is not given
 * (not loaded, unavailable, or shown by an earlier block) or is not the one the block names leaves only the own shows.
 * Pure; idempotent on its own output (items with `source` are a merge's and are merged anew). The result may have no
 * items; callers drop such blocks (visitors through past-events' blocksShownNow, the preview through useFeedMerge).
 */
export function withFeed(block: Events, feed: EventFeed | undefined, now: Date = new Date()): Events {
  if (block.feed === undefined) return block;
  if (feed === undefined || !names(block.feed, feed)) {
    const own = ownShows(block.items);
    return own.length === block.items.length ? block : { ...block, items: own };
  }
  return { ...block, items: merge(block, feed, now).items };
}

/** Every events block of a page through withFeed, matching feeds by provider and id; a feed goes to its feedHolder only. */
export function withEventFeeds(page: Page, feeds: readonly EventFeed[], now: Date = new Date()): Page {
  const blocks = page.blocks.map((block) => {
    if (block.type !== "events" || block.feed === undefined) return block;
    const ref = block.feed;
    const feed = feedHolder(page.blocks, ref, now) === block.id ? feeds.find((candidate) => names(ref, candidate)) : undefined;
    return withFeed(block, feed, now);
  });
  return blocks.some((block, index) => block !== page.blocks[index]) ? { ...page, blocks } : page;
}

/**
 * The artist a Ticketmaster artist link names (ADR 0104): its numeric id, and a search term from the `<slug>-tickets`
 * segment ("nachtfalter-tickets" → "nachtfalter"; empty when the link has no such segment). Null for anything that is
 * not a Ticketmaster artist link, event links included. The Add sheet's hint, the demo's search and the lookup route
 * read it; it lives here, not in detect.ts, because detectLink is on the dashboard's first load and this is not
 * (ADR 0104, Budgets).
 */
export function ticketmasterArtist(url: string): { query: string; artistId: string } | null {
  const detection = detectLink(url);
  if (detection?.platform !== "ticketmaster" || !detection.id?.startsWith("artist:")) return null;
  const slug = new URL(detection.url).pathname.split("/").find((segment) => segment.endsWith("-tickets")) ?? "";
  let words = slug.slice(0, -"-tickets".length);
  try {
    words = decodeURIComponent(words);
  } catch {
    // A broken escape stays as it was typed.
  }
  return { query: words.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim(), artistId: detection.id.slice("artist:".length) };
}
