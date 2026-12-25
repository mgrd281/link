import type { BookingContext, BookingHours, BookingOffer, BookingRow, BookingView, BookingWeek, HoursGroup, OfferService, RowPrice } from "./booking";
import { blockActive, selfTitle } from "./project";
import { BOOKING_ACTION_ID, BOOKING_PATH, HERO_LINKS, type ContactKind, type LinkIcon } from "./rules";
import type { Block, BlockOf, Page } from "./schema";

/**
 * The merge of ADR 0110 §7, `withBookingOffer`, with what only it needs (the rows, the week, the booking addresses):
 * see ./booking for what it does. A file of its own so the pieces every page needs (`bookingView`, `bookingBarLink`,
 * the constants and the readers) stay small where the merge is not run: a bundler keeps one copy of a module with every
 * export any chunk uses, so the dashboard's previews, which load the merge lazily, would otherwise grow the creator
 * page's and the dashboard's first load by it. Published as `@linkyo/blocks/booking-merge`.
 */

type Link = BlockOf<"link">;
type Contact = BlockOf<"contact">;
type Booking = BlockOf<"booking">;
type ShownBooking = Booking & { live?: BookingView | null | undefined };
/** The bar-only derived action, carried beside the page (`bookingBarLink` in ./booking reads it). */
type BookingPage = Page & { bookingBar?: Link | undefined };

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

function rowPrice(service: OfferService): RowPrice {
  const priced = service.options.filter((option) => option.priceCents !== null && (option.priceMode === "fixed" || option.priceMode === "from"));
  if (priced.length === 0) return service.options.every((option) => option.priceMode === "free") ? { kind: "free" } : { kind: "request" };
  const cents = Math.min(...priced.map((option) => option.priceCents ?? 0));
  const from = priced.some((option) => option.priceMode === "from") || priced.length < service.options.length || priced.some((option) => option.priceCents !== cents);
  return { kind: "amount", cents, currency: service.currency, from };
}

function row(service: OfferService, offer: BookingOffer, ctx: Pick<BookingContext, "username" | "language">): BookingRow {
  const kinds = new Map(offer.places.map((place) => [place.id, place.kind]));
  const places = [...new Set(service.options.flatMap((option) => kinds.get(option.placeId) ?? []))];
  const [only] = service.options;
  const query = new URLSearchParams({ service: service.id });
  // A service with one option leads straight to step 2 with the option set.
  if (only && service.options.length === 1) {
    query.set("place", only.placeId);
    query.set("minutes", String(only.minutes));
  }
  if (ctx.language) query.set("lang", ctx.language);
  return {
    id: service.id,
    title: service.title,
    minutes: [...new Set(service.options.map((option) => option.minutes))].sort((a, b) => a - b),
    price: rowPrice(service),
    places,
    href: `${bookingHref(ctx.username)}?${query.toString()}`,
  };
}

/**
 * The flow's address on the page: `/<username>/termin`, relative, so it stays on whatever host serves the page; with
 * `language`, in that one (`?lang=en`, `BookingContext.language`).
 */
export const bookingHref = (username: string, language?: string): string => `/${username.toLowerCase()}/${BOOKING_PATH}${language ? `?lang=${language}` : ""}`;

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
  const href = bookingHref(ctx.username, ctx.language);
  const hours: BookingWeek | null = ctx.hours ? { zone: ctx.hours.timeZone, groups: hoursGroups(ctx.hours), ...(ctx.hours.opening ? { opening: true as const } : {}) } : null;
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
      const view = viewOf(block, offer, hours, ctx, derived || ownLink);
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

function viewOf(block: Booking, offer: BookingOffer | null, hours: BookingWeek | null, ctx: BookingContext, heroAction: boolean): BookingView | null {
  const drawnHours = block.hours === true ? hours : null;
  if (offer === null) return drawnHours ? { rows: [], hours: drawnHours, all: null } : null;
  const byId = new Map(offer.services.map((service) => [service.id, service]));
  const services = block.services === undefined ? offer.services : block.services.flatMap((id) => byId.get(id) ?? []);
  const rows = services.map((service) => row(service, offer, ctx));
  if (rows.length === 0 && drawnHours === null) return null;
  return { rows, hours: drawnHours, all: heroAction ? null : bookingHref(ctx.username, ctx.language) };
}
