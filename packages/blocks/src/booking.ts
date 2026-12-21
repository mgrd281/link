import { blockActive, selfTitle } from "./project";
import { HERO_LINKS } from "./rules";
import type { Block, BlockOf, ContactKind, LinkIcon, Page } from "./schema";

/**
 * Appointments on the creator page (ADR 0110 §7): the booking block's rows and the derived "Termin buchen" action,
 * computed at render from the live offer and never written into the page. One pure function, `withBookingOffer`,
 * applied by the page loader after `public_page_extras()` (and by the dashboard's previews, so the creator sees what
 * visitors see):
 *
 * - **No offer** (bookings off, paused, the gate closed, hidden, the page not public): every way into the flow leaves
 *   the page. Link blocks and section actions whose address is the account's booking route go, a `barAction` that
 *   named such a link is unset (the bar then falls back as it does when unset), a contact band's primary that pointed
 *   there falls back to its next way (and a band with no other way goes), and booking blocks are not drawn, except
 *   that one with `hours: true` keeps its hours list while the hours are there. A page without any of these comes out
 *   as the very same object.
 * - **An offer:** the first shown booking block gets its rows (the services it names, or every active one); with
 *   `pageAction` on and no own link to the route, a transient link "Termin buchen" (`BOOKING_ACTION_ID`) is put first
 *   among the opening section's links while that section holds fewer than `HERO_LINKS`; with a full section it is only
 *   the bar's action (`bookingBarLink`). An unset `barAction` becomes it.
 * - **One booking entry per kind:** the hero action (derived or the creator's own link) or the block's foot action
 *   ("Alle freien Termine"), never both; the block's rows once; the compact bar once.
 *
 * What the renderer draws of a booking block travels on the block as `live` (`bookingView`), set here and nowhere else:
 * the schema strips unknown keys, so a stored page can never carry one, and every call recomputes it. A booking block
 * without it is not drawn (`blocksShownNow`, ./events).
 *
 * Nothing here imports Zod (the schema types are type-only), so creator pages use it without the schemas in their
 * JavaScript. Published as `@linkyo/blocks/booking` only, never from the package's index.
 */

type Link = BlockOf<"link">;
type Contact = BlockOf<"contact">;
type Booking = BlockOf<"booking">;

/** The derived action's block id: the beacon counts its taps through `data-block` like any link's (ADR 0081). */
export const BOOKING_ACTION_ID = "booking-action";

/** The flow's address segment under a creator (ADR 0110 §1): `termin` in every language. */
export const BOOKING_PATH = "termin";

// ─── The offer, as SQL builds it ─────────────────────────────────────────────────────────────

export const PLACE_KINDS = ["studio", "visit", "video", "phone"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export const PRICE_MODES = ["fixed", "from", "free", "on_request"] as const;
export type PriceMode = (typeof PRICE_MODES)[number];

export interface OfferOption {
  id: string;
  minutes: number;
  placeId: string;
  priceMode: PriceMode;
  priceCents: number | null;
}

export interface OfferService {
  id: string;
  title: string;
  currency: string;
  options: OfferOption[];
}

export interface OfferPlace {
  id: string;
  kind: PlaceKind;
  label: string;
}

/** What the page needs of `booking_offer_for()`'s answer (supabase/migrations/20261220100000_bookings.sql). */
export interface BookingOffer {
  pageAction: boolean;
  services: OfferService[];
  places: OfferPlace[];
}

/** The weekly hours in the account's zone: weekday 1 (Monday) to 7, each with its ranges in minutes after midnight. */
export interface BookingHours {
  timeZone: string;
  days: { weekday: number; ranges: [number, number][] }[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isMinute = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1440;
const known = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);

/**
 * The offer as `public_page_extras()` hands it out, or null: anything that does not read as one (and an offer without
 * a single service with an option at a known place) counts as none, so a bad answer never draws a dead row.
 */
export function readBookingOffer(raw: unknown): BookingOffer | null {
  if (!isRecord(raw) || !Array.isArray(raw.services) || !Array.isArray(raw.places)) return null;
  const places = raw.places.flatMap((place): OfferPlace[] =>
    isRecord(place) && isText(place.id) && known(PLACE_KINDS, place.kind) ? [{ id: place.id, kind: place.kind, label: typeof place.label === "string" ? place.label : "" }] : [],
  );
  const placeIds = new Set(places.map((place) => place.id));
  const services = raw.services.flatMap((service): OfferService[] => {
    if (!isRecord(service) || !isText(service.id) || !isText(service.title) || !Array.isArray(service.options)) return [];
    const options = service.options.flatMap((option): OfferOption[] => {
      if (!isRecord(option) || !isText(option.id) || !isText(option.placeId) || !placeIds.has(option.placeId)) return [];
      if (typeof option.minutes !== "number" || !Number.isInteger(option.minutes) || option.minutes < 1 || !known(PRICE_MODES, option.priceMode)) return [];
      const cents = typeof option.priceCents === "number" && Number.isInteger(option.priceCents) && option.priceCents >= 0 ? option.priceCents : null;
      if ((option.priceMode === "fixed" || option.priceMode === "from") && cents === null) return [];
      return [{ id: option.id, minutes: option.minutes, placeId: option.placeId, priceMode: option.priceMode, priceCents: cents }];
    });
    if (options.length === 0) return [];
    return [{ id: service.id, title: service.title, currency: isText(service.currency) ? service.currency : "EUR", options }];
  });
  if (services.length === 0) return null;
  return { pageAction: raw.pageAction !== false, services, places };
}

/** The weekly hours as `public_page_extras()` hands them out, or null (also for a day or range that is not one). */
export function readBookingHours(raw: unknown): BookingHours | null {
  if (!isRecord(raw) || !isText(raw.timeZone) || !Array.isArray(raw.days)) return null;
  const days: BookingHours["days"] = [];
  for (const day of raw.days) {
    if (!isRecord(day) || typeof day.weekday !== "number" || !Number.isInteger(day.weekday) || day.weekday < 1 || day.weekday > 7 || !Array.isArray(day.ranges)) return null;
    const ranges: [number, number][] = [];
    for (const range of day.ranges) {
      if (!Array.isArray(range) || !isMinute(range[0]) || !isMinute(range[1]) || range[0] >= range[1]) return null;
      ranges.push([range[0], range[1]]);
    }
    if (ranges.length > 0) days.push({ weekday: day.weekday, ranges });
  }
  return days.length > 0 ? { timeZone: raw.timeZone, days } : null;
}

/** A run of weekdays (1 Monday … 7 Sunday) that share the same ranges: "Mo–Fr 9–13 und 14–20". */
export interface HoursGroup {
  from: number;
  to: number;
  ranges: [number, number][];
}

/** The week merged: ranges that touch become one, consecutive days with equal ranges one group, in weekday order. */
export function hoursGroups(hours: BookingHours): HoursGroup[] {
  const merged = [...hours.days]
    .sort((a, b) => a.weekday - b.weekday)
    .map((day) => {
      const ranges: [number, number][] = [];
      for (const [start, end] of [...day.ranges].sort((a, b) => a[0] - b[0])) {
        const last = ranges.at(-1);
        if (last && start <= last[1]) last[1] = Math.max(last[1], end);
        else ranges.push([start, end]);
      }
      return { weekday: day.weekday, ranges };
    });
  const groups: HoursGroup[] = [];
  for (const day of merged) {
    const last = groups.at(-1);
    if (last?.to === day.weekday - 1 && JSON.stringify(last.ranges) === JSON.stringify(day.ranges)) last.to = day.weekday;
    else groups.push({ from: day.weekday, to: day.weekday, ranges: day.ranges });
  }
  return groups;
}

// ─── What the block draws ────────────────────────────────────────────────────────────────────

/** A row's price: the lowest amount (with "ab" when options differ or a price is a "from"), free, or on request. */
export type RowPrice = { kind: "amount"; cents: number; currency: string; from: boolean } | { kind: "free" } | { kind: "request" };

/** One service as a row of the block: its durations, price, kinds of place and where the row leads. */
export interface BookingRow {
  id: string;
  title: string;
  /** Every duration the service offers, shortest first. */
  minutes: number[];
  price: RowPrice;
  /** The kinds of place it is offered at, in the offer's order. */
  places: PlaceKind[];
  href: string;
}

/** The week a block with `hours: true` lists: its zone (an IANA id) and the merged groups of days. */
export interface BookingWeek {
  zone: string;
  groups: HoursGroup[];
}

/** What a booking block draws: its rows, the hours (merged) and the foot action's address (null: not drawn). */
export interface BookingView {
  rows: BookingRow[];
  hours: BookingWeek | null;
  all: string | null;
}

type ShownBooking = Booking & { live?: BookingView | null | undefined };

/** What withBookingOffer computed for a booking block, or null (not computed here, or nothing to draw). */
export function bookingView(block: Block): BookingView | null {
  if (block.type !== "booking") return null;
  return (block as ShownBooking).live ?? null;
}

function rowPrice(service: OfferService): RowPrice {
  const priced = service.options.filter((option) => option.priceCents !== null && (option.priceMode === "fixed" || option.priceMode === "from"));
  if (priced.length === 0) return service.options.every((option) => option.priceMode === "free") ? { kind: "free" } : { kind: "request" };
  const cents = Math.min(...priced.map((option) => option.priceCents ?? 0));
  const from = priced.some((option) => option.priceMode === "from") || priced.length < service.options.length || priced.some((option) => option.priceCents !== cents);
  return { kind: "amount", cents, currency: service.currency, from };
}

function row(service: OfferService, offer: BookingOffer, href: string): BookingRow {
  const kinds = new Map(offer.places.map((place) => [place.id, place.kind]));
  const places = [...new Set(service.options.flatMap((option) => kinds.get(option.placeId) ?? []))];
  const [only] = service.options;
  const query = new URLSearchParams({ service: service.id });
  // A service with one option leads straight to step 2 with the option set.
  if (only && service.options.length === 1) {
    query.set("place", only.placeId);
    query.set("minutes", String(only.minutes));
  }
  return {
    id: service.id,
    title: service.title,
    minutes: [...new Set(service.options.map((option) => option.minutes))].sort((a, b) => a - b),
    price: rowPrice(service),
    places,
    href: `${href}?${query.toString()}`,
  };
}

// ─── Addresses ───────────────────────────────────────────────────────────────────────────────

/** Where the derived action and the rows lead, and the words the derived action carries (in the page's language). */
export interface BookingContext {
  username: string;
  /** Linkyo's own hosts ("link-web-one.vercel.app"), where `/<username>/termin` is the account's booking route. */
  hosts: readonly string[];
  /** The account's own domains (ADR 0125), where `/termin` alone is. */
  domains?: readonly string[] | undefined;
  /** The weekly hours as SQL hands them out (`readBookingHours`), drawn by a block with `hours: true`. */
  hours: BookingHours | null;
  now?: Date | undefined;
  words: {
    /** "Termin buchen". */
    action: string;
    /** "Buchen": the compact bar's label. */
    bar: string;
    /** The derived link's second line ("Freie Zeiten ansehen"). */
    subtitle: string;
    /** The contact kinds' words, for a contact way that becomes the band's primary. */
    kinds: Readonly<Record<ContactKind, string>>;
  };
}

/** The flow's address on the page: `/<username>/termin`, relative, so it stays on whatever host serves the page. */
export const bookingHref = (username: string): string => `/${username.toLowerCase()}/${BOOKING_PATH}`;

const hostOf = (host: string): string => host.toLowerCase().replace(/^www\./, "");

/**
 * Whether an address is the account's own booking route: `/<username>/termin` relative or on Linkyo's hosts, or
 * `/termin` on one of the account's domains; with any query or fragment, with or without a closing slash.
 */
export function isBookingAddress(url: string, ctx: Pick<BookingContext, "username" | "hosts" | "domains">): boolean {
  const trimmed = url.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://relative.invalid");
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const relative = parsed.hostname === "relative.invalid" && trimmed.startsWith("/") && !trimmed.startsWith("//");
  const host = hostOf(parsed.hostname);
  const segments = parsed.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
  if (segments.length === 2 && segments[0] === ctx.username.toLowerCase() && segments[1] === BOOKING_PATH) {
    return relative || ctx.hosts.some((own) => hostOf(own) === host);
  }
  if (segments.length === 1 && segments[0] === BOOKING_PATH && !relative) return (ctx.domains ?? []).some((own) => hostOf(own) === host);
  return false;
}

// ─── The merge ───────────────────────────────────────────────────────────────────────────────

/** The bar-only derived action (an opening section already full), carried beside the page, never among its blocks. */
type BookingPage = Page & { bookingBar?: Link | undefined };

/**
 * The derived action when it is only the bar's (the opening section already holds `HERO_LINKS` links), or null. The
 * Poster's bar asks here when the profile's `barAction` names it and no block on the page carries that id.
 */
export function bookingBarLink(page: Page): Link | null {
  const bar = (page as BookingPage).bookingBar;
  return bar !== undefined && page.profile.barAction === BOOKING_ACTION_ID ? bar : null;
}

const KIND_ICONS: Readonly<Record<ContactKind, LinkIcon>> = { email: "mail", phone: "phone", whatsapp: "chat", calendar: "calendar", cv: "file", link: "link" };

/** A contact band without its ways into the flow: unchanged, changed, or gone (its only way led there). */
function contactWithout(block: Contact, leads: (url: string) => boolean): Contact | null {
  const links = block.links ?? [];
  const kept = links.filter((link) => !leads(link.url));
  if (!leads(block.primary.url)) return kept.length === links.length ? block : { ...block, links: kept };
  const [next, ...rest] = kept;
  if (!next) return null;
  return { ...block, primary: { label: next.label?.trim() ? next.label : "", url: next.url, icon: KIND_ICONS[next.kind] }, links: rest };
}

/** Where the opening section (before the first section title, titled block or contact band) ends, and its links. */
function openingSection(blocks: readonly Block[], now: Date): { end: number; links: number[] } {
  const links: number[] = [];
  let end = blocks.length;
  for (const [index, block] of blocks.entries()) {
    if (block.type === "socials") continue;
    if (block.type === "header" || block.type === "contact" || selfTitle(block) !== null) {
      end = index;
      break;
    }
    if (block.type === "link" && blockActive(block, now)) links.push(index);
  }
  return { end, links };
}

/**
 * The page as visitors see it with the account's live offer (or none): see the file's comment. Pure: the page given is
 * never changed, and a page without any booking part comes back as the same object.
 */
export function withBookingOffer(page: Page, offer: BookingOffer | null, ctx: BookingContext): Page {
  const now = ctx.now ?? new Date();
  const leads = (url: string): boolean => isBookingAddress(url, ctx);
  const href = bookingHref(ctx.username);
  const hours: BookingWeek | null = ctx.hours ? { zone: ctx.hours.timeZone, groups: hoursGroups(ctx.hours) } : null;
  let changed = false;
  const dropped = new Set<string>();
  // The creator's own links into the flow (kept with an offer, dropped without).
  const ownLink = page.blocks.some((block) => block.type === "link" && block.id !== BOOKING_ACTION_ID && blockActive(block, now) && leads(block.url));
  let derived = false;
  let blocks: Block[] = [];
  for (const block of page.blocks) {
    if (block.type === "link" && (block.id === BOOKING_ACTION_ID || (offer === null && leads(block.url)))) {
      // A derived action from an earlier pass is computed again below; an own link goes only without an offer.
      dropped.add(block.id);
      changed = true;
      continue;
    }
    if (offer === null && block.type === "header" && block.action !== undefined && leads(block.action.url)) {
      const { action: _action, ...rest } = block;
      blocks.push(rest);
      changed = true;
      continue;
    }
    if (offer === null && block.type === "contact") {
      const band = contactWithout(block, leads);
      if (band !== block) changed = true;
      if (band === null) continue;
      blocks.push(band.primary.label === "" ? { ...band, primary: { ...band.primary, label: labelOf(block, band, ctx) } } : band);
      continue;
    }
    if (block.type === "booking") {
      changed = true;
      const { live: _live, ...rest } = block as ShownBooking;
      blocks.push(rest);
      continue;
    }
    blocks.push(block);
  }
  // The derived action: with an offer that asks for it and no own link into the flow.
  let bar: Link | undefined;
  if (offer?.pageAction === true && !ownLink) {
    const action: Link = {
      id: BOOKING_ACTION_ID,
      type: "link",
      visible: true,
      highlight: false,
      title: ctx.words.action,
      subtitle: ctx.words.subtitle,
      url: href,
      icon: "calendar",
      barLabel: ctx.words.bar,
    };
    const opening = openingSection(blocks, now);
    if (opening.links.length < HERO_LINKS) {
      const at = opening.links[0] ?? opening.end;
      blocks = [...blocks.slice(0, at), action, ...blocks.slice(at)];
      derived = true;
    } else {
      bar = action;
    }
    changed = true;
  }
  // The booking blocks: the first shown one draws (rows with an offer; hours with `hours: true`), the others never.
  if (page.blocks.some((block) => block.type === "booking")) {
    let drawn = false;
    blocks = blocks.map((block): Block => {
      if (block.type !== "booking" || drawn || !blockActive(block, now)) return block;
      const view = viewOf(block, offer, hours, href, derived || ownLink);
      if (view === null) return block;
      drawn = true;
      return { ...block, live: view } as ShownBooking;
    });
  }
  if (!changed) return page;
  // The bar's action: kept unless it named a link that went; unset becomes the derived action.
  const named = page.profile.barAction;
  let barAction = named !== undefined && dropped.has(named) && named !== BOOKING_ACTION_ID ? undefined : named;
  if (named === BOOKING_ACTION_ID) barAction = undefined;
  if (barAction === undefined && (derived || bar !== undefined)) barAction = BOOKING_ACTION_ID;
  const { barAction: _bar, ...rest } = page.profile;
  const profile = barAction === undefined ? rest : { ...rest, barAction };
  const { bookingBar: _old, ...shown } = page as BookingPage;
  return { ...shown, profile, blocks, ...(bar ? { bookingBar: bar } : {}) };
}

/** A contact way that became the band's primary without words of its own takes its kind's words. */
function labelOf(before: Contact, band: Contact, ctx: BookingContext): string {
  const kind = (before.links ?? []).find((link) => link.url === band.primary.url)?.kind ?? "link";
  return ctx.words.kinds[kind];
}

function viewOf(block: Booking, offer: BookingOffer | null, hours: BookingWeek | null, href: string, heroAction: boolean): BookingView | null {
  const drawnHours = block.hours === true ? hours : null;
  if (offer === null) return drawnHours ? { rows: [], hours: drawnHours, all: null } : null;
  const byId = new Map(offer.services.map((service) => [service.id, service]));
  const services = block.services === undefined ? offer.services : block.services.flatMap((id) => byId.get(id) ?? []);
  const rows = services.map((service) => row(service, offer, href));
  if (rows.length === 0 && drawnHours === null) return null;
  return { rows, hours: drawnHours, all: heroAction ? null : href };
}
