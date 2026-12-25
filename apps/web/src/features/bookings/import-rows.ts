import type { Block, Page } from "@linkyo/blocks";
import type { PlaceKind, PriceMode } from "@linkyo/blocks/booking";
import { BOOKING_ACTION_ID } from "@linkyo/blocks/rules";

/*
 * "Aus deiner Seite übernehmen" (ADR 0110 §14, setup step 1): the services a page already lists, read from its link rows'
 * titles and second lines ("30 Min. per Video · 90 € pauschal", "50 min · online or in Lisbon", Chili's price list with
 * one length per line, "60 Min. · 69 € · Hausbesuch 99 €" over "90 Min. · 89 € · Hausbesuch 119 €"). Pure and
 * forgiving: a row counts once its second line names a length or a price; what it does not say stays open (a length is
 * null and is asked; a place is null and takes the first place chosen). Booking online takes a fixed price or none (ADR
 * 0143): where the row names no exact one ("ab 99 €", "auf Anfrage", nothing) the amount is null and is asked.
 * Nothing is invented: every number comes from the row.
 *
 * A second line is split into its lines, and each line at "·" (the pages' separator; "|" and "•" too). Each part may
 * carry a length ("60 Min.", "1 Std.", "50 min"), a price ("69 €", "ab 99 €", "€90", "kostenlos", "auf Anfrage") and
 * places ("im Studio", "per Video", "Hausbesuch", "online or in Lisbon", "telefonisch"). A part with a length starts an
 * option; a part with a price and a place of its own ("Hausbesuch 99 €") is an option of that place, of its line's
 * first length (else the row's first length); a price alone goes to the option before it that has none; places alone
 * hold for the whole row ("nur im Studio"), and two of them ("online or in Lisbon") give each length one option per
 * place.
 */

export interface ImportedOption {
  /** Null when the row names no length: the setup asks for it. */
  minutes: number | null;
  /** Null when the row names no place: the setup's first place. */
  place: PlaceKind | null;
  priceMode: Extract<PriceMode, "fixed" | "free">;
  /** Null for a fixed price the row does not name exactly: the setup asks for it. */
  priceCents: number | null;
}

export interface ImportedService {
  /** The link block the service was read from. */
  blockId: string;
  title: string;
  currency: "EUR" | "USD" | "GBP" | "CHF";
  options: ImportedOption[];
}

export interface ImportedRows {
  services: ImportedService[];
  /**
   * A run of at least two imported rows under one header (Chili's "Massagen & Preise"): the booking block can take their
   * place. `at` is the first row's index among the page's blocks, `ids` the rows.
   */
  replaceable: { header: string | null; ids: string[] } | null;
}

/** Isolates, joiners and no-break spaces the pages use to keep a price in one piece, as plain text. */
const plain = (text: string) =>
  text
    .replace(/[\u2066-\u2069\u200E\u200F\u2060\u200B]/g, "")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const LENGTH = /(\d{1,3}(?:[.,]5)?)\s*(min(?:uten|utes|s)?\.?|std\.?|stunden?|hours?|hrs?\.?|h)(?![a-zäöü])/i;
const PRICE_BEFORE = /(€|\$|£|chf)\s*(\d{1,5}(?:[.,]\d{1,2})?)/i;
const PRICE_AFTER = /(\d{1,5}(?:[.,]\d{1,2})?)\s*(€|eur(?:o)?\b|\$|£|chf\b|usd\b|gbp\b)/i;
const FROM = /\b(ab|from|starting at)\b|^\s*von\b/i;
const FREE = /\b(kostenlos|gratis|unentgeltlich|free)\b|مجان/i;
const ON_REQUEST = /\b(auf anfrage|on request|nach vereinbarung)\b|عند الطلب/i;

const PLACE_WORDS: readonly [PlaceKind, RegExp][] = [
  ["visit", /hausbesuch|home ?visit|bei dir|bei ihnen|at your (place|home)|زيارة منزلية/i],
  ["video", /\bvideo|\bonline\b|\bzoom\b|\bteams\b|google meet|فيديو|عبر الإنترنت/i],
  ["phone", /telefon|\bphone\b|\bcall\b|anruf|هاتف/i],
  ["studio", /studio|praxis|kanzlei|büro|\boffice\b|vor ort|in person|استوديو|العيادة|المكتب/i],
];
/** "in Lisbon", "in Hamburg": a city named for a place of one's own (a visit names its area the same way, so not then). */
const CITY = /\bin [A-ZÄÖÜ][\wäöüß-]+/;

function currencyOf(symbol: string): ImportedService["currency"] {
  const lower = symbol.toLowerCase();
  if (lower === "$" || lower === "usd") return "USD";
  if (lower === "£" || lower === "gbp") return "GBP";
  if (lower === "chf") return "CHF";
  return "EUR";
}

const cents = (amount: string) => Math.round(Number(amount.replace(",", ".")) * 100);

interface Part {
  minutes: number | null;
  price: { mode: PriceMode; cents: number | null; currency: ImportedService["currency"] | null } | null;
  places: PlaceKind[];
}

/** One part of a second line: its length, its price and its places, each found or null. */
export function readPart(raw: string): Part {
  const text = plain(raw);
  let minutes: number | null = null;
  const length = LENGTH.exec(text);
  if (length?.[1] && length[2]) {
    const value = Number(length[1].replace(",", "."));
    minutes = /^(std|stunde|hour|hr|h)/i.test(length[2]) ? Math.round(value * 60) : Math.round(value);
    if (minutes < 5 || minutes > 720) minutes = null;
  }
  let price: Part["price"] = null;
  const before = PRICE_BEFORE.exec(text);
  const after = PRICE_AFTER.exec(text);
  if (after?.[1] && after[2]) price = { mode: FROM.test(text) ? "from" : "fixed", cents: cents(after[1]), currency: currencyOf(after[2]) };
  else if (before?.[1] && before[2]) price = { mode: FROM.test(text) ? "from" : "fixed", cents: cents(before[2]), currency: currencyOf(before[1]) };
  else if (FREE.test(text)) price = { mode: "free", cents: null, currency: null };
  else if (ON_REQUEST.test(text)) price = { mode: "on_request", cents: null, currency: null };
  // A length's own words ("60 Min.") are no place; neither is a price's.
  const rest = text.replace(LENGTH, " ").replace(PRICE_AFTER, " ").replace(PRICE_BEFORE, " ");
  const places = PLACE_WORDS.filter(([, words]) => words.test(rest)).map(([kind]) => kind);
  if (!places.includes("studio") && !places.includes("visit") && CITY.test(rest)) places.push("studio");
  return { minutes, price, places };
}

/** A row's title without the verb the page asks with: "Erstberatung buchen" → "Erstberatung", "Book a 1:1 session" → "1:1 session". */
export function serviceTitle(title: string): string {
  const text = plain(title)
    .replace(/\s+(buchen|vereinbaren|anfragen|reservieren)$/i, "")
    .replace(/^(book|schedule|reserve)\s+(an?\s+)?/i, "")
    .replace(/^احجز\s+/, "")
    .trim();
  return text.slice(0, 80);
}

/** The options of one row, or none when its second line names neither a length nor a price. */
export function readRow(subtitle: string): { options: ImportedOption[]; currency: ImportedService["currency"] } | null {
  // Each part keeps its line: a place's own price ("Hausbesuch 119 €") belongs to its line's length.
  const parts = subtitle.split(/\r?\n/).flatMap((line, at) =>
    plain(line)
      .split(/\s[·|•]\s|\s·|·\s/)
      .map((text) => ({ ...readPart(text), line: at })),
  );
  if (!parts.some((part) => part.minutes !== null || (part.price !== null && part.price.mode !== "on_request"))) return null;
  interface Draft {
    minutes: number | null;
    place: PlaceKind | null;
    price: Part["price"];
    line: number;
  }
  const drafts: Draft[] = [];
  let rowPlaces: PlaceKind[] = [];
  let rowPrice: Part["price"] = null;
  let currency: ImportedService["currency"] | null = null;
  for (const part of parts) {
    if (part.price?.currency) currency ??= part.price.currency;
    if (part.minutes !== null) {
      drafts.push({ minutes: part.minutes, place: part.places.length === 1 ? (part.places[0] ?? null) : null, price: part.price, line: part.line });
      if (part.places.length > 1) rowPlaces = part.places;
    } else if (part.price && part.places.length === 1) {
      drafts.push({ minutes: null, place: part.places[0] ?? null, price: part.price, line: part.line });
    } else if (part.price) {
      const open = drafts.find((draft) => draft.price === null);
      if (open) open.price = part.price;
      else if (part.price.mode === "free" || part.price.mode === "on_request") rowPrice = part.price;
      else drafts.push({ minutes: null, place: null, price: part.price, line: part.line });
    } else if (part.places.length > 0) {
      rowPlaces = part.places;
    }
  }
  if (drafts.length === 0) drafts.push({ minutes: null, place: null, price: rowPrice, line: 0 });
  // A place's own option without a length takes its line's first length ("Hausbesuch 99 €" beside "30 Min. 39 €"), else
  // the row's first length.
  const firstLength = (line: number) => (drafts.find((draft) => draft.line === line && draft.minutes !== null) ?? drafts.find((draft) => draft.minutes !== null))?.minutes ?? null;
  const options: ImportedOption[] = [];
  for (const draft of drafts) {
    const price = draft.price ?? rowPrice;
    const base = {
      minutes: draft.minutes ?? (draft.place !== null ? firstLength(draft.line) : null),
      priceMode: price?.mode === "free" ? ("free" as const) : ("fixed" as const),
      priceCents: price?.mode === "fixed" ? price.cents : null,
    };
    const places: (PlaceKind | null)[] = draft.place !== null ? [draft.place] : rowPlaces.length > 0 ? rowPlaces : [null];
    for (const place of places) {
      if (!options.some((option) => option.minutes === base.minutes && option.place === place && option.priceMode === base.priceMode && option.priceCents === base.priceCents)) options.push({ ...base, place });
    }
  }
  return { options: options.slice(0, 8), currency: currency ?? "EUR" };
}

const isRow = (block: Block): block is Extract<Block, { type: "link" }> => block.type === "link" && block.id !== BOOKING_ACTION_ID && block.visible && (block.subtitle ?? "").trim() !== "";

/** Every service the page's link rows describe, at most 20, and the run of rows a booking block could replace. */
export function importRows(page: Pick<Page, "blocks">): ImportedRows {
  const services: ImportedService[] = [];
  for (const block of page.blocks) {
    if (!isRow(block) || services.length >= 20) continue;
    const read = readRow(block.subtitle ?? "");
    const title = serviceTitle(block.title);
    if (!read || title === "") continue;
    services.push({ blockId: block.id, title, currency: read.currency, options: read.options });
  }
  return { services, replaceable: replaceableRun(page.blocks, new Set(services.map((service) => service.blockId))) };
}

/** The longest run of at least two imported rows with nothing but text between them, and the header above it. */
function replaceableRun(blocks: readonly Block[], imported: ReadonlySet<string>): ImportedRows["replaceable"] {
  let best: { header: string | null; ids: string[] } | null = null;
  let header: string | null = null;
  let run: string[] = [];
  const close = () => {
    if (run.length >= 2 && (!best || run.length > best.ids.length)) best = { header, ids: run };
    run = [];
  };
  for (const block of blocks) {
    if (block.type === "header") {
      close();
      header = block.title;
    } else if (imported.has(block.id)) run.push(block.id);
    else if (block.type !== "text" && block.type !== "image" && block.type !== "video") close();
  }
  close();
  return best;
}

/**
 * The page with a booking block in place of the rows (`replaceable.ids`): the block stands where the first row stood,
 * titled by nothing of its own (the header above names it), with every service; the rows go.
 */
export function replaceRowsWithBlock(page: Page, ids: readonly string[], blockId: string): Page {
  const gone = new Set(ids);
  const first = page.blocks.findIndex((block) => gone.has(block.id));
  if (first < 0) return page;
  const booking: Block = { id: blockId, type: "booking", visible: true, highlight: false };
  const blocks = page.blocks.flatMap((block, index): Block[] => (index === first ? [booking] : gone.has(block.id) ? [] : [block]));
  return { ...page, blocks };
}
