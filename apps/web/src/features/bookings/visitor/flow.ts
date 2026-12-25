/**
 * The visitor flow's model (ADR 0110 §8): the live offer as the flow reads it, the address's choices and what they
 * resolve to (the step, the service, the place, the duration, the option), and the flow's addresses. Pure and free of
 * server code, so the server-rendered steps and the island read one model.
 *
 * State lives in the address: `?service=&place=&minutes=&day=&start=&view=&month=&tz=` plus `lang` (the key's), one
 * history entry per step, so Back keeps every choice.
 */

import type { WithdrawalRight } from "@/features/legal/visitor-withdrawal";

export type PlaceKind = "studio" | "visit" | "video" | "phone";
/** Consumers book a price they are told or none: "from" and "on request" are not read (§ 312j (2) BGB). */
export type PriceMode = "free" | "fixed";
export type Approval = "auto" | "manual";
export type FlowLang = "de" | "en" | "ar";

export interface FlowOption {
  id: string;
  minutes: number;
  placeId: string;
  priceMode: PriceMode;
  priceCents: number | null;
  approval: Approval;
  /** With a price: the visitor's right to withdraw from the contract. */
  withdrawal: WithdrawalRight;
  /** With a price: the database's digest of what the page shows of it. The form sends it back; null when there is none. */
  agreed: string | null;
}

export interface FlowService {
  id: string;
  title: string;
  description: string | null;
  currency: string;
  minNoticeMinutes: number;
  maxDaysAhead: number;
  options: FlowOption[];
}

export interface FlowPlace {
  id: string;
  kind: PlaceKind;
  label: string;
  /** The studio's address, the visit's area; never a video link (null for video). */
  detail: string | null;
  /** Video only: the creator sends the link (no link stored). */
  sendsLinkSelf: boolean;
  /** Travel time is planned around a visit. */
  travel: boolean;
}

export interface FlowOffer {
  displayName: string;
  avatar: string | null;
  timeZone: string;
  rules: { cancelUntilMinutes: number; policy: string | null; paymentNote: string | null };
  fields: { phone: "off" | "optional" | "required"; note: boolean };
  services: FlowService[];
  places: FlowPlace[];
  /** The public legal notice; empty where it says nothing. */
  legal: { name: string; address: string; email: string; phone: string };
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const count = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const PLACE_KINDS: readonly string[] = ["studio", "visit", "video", "phone"];
const PRICE_MODES: readonly string[] = ["free", "fixed"];

function readOption(raw: unknown): FlowOption | null {
  const row = record(raw);
  const id = text(row?.id);
  const placeId = text(row?.placeId);
  if (!row || !id || !placeId || typeof row.minutes !== "number" || !PRICE_MODES.includes(String(row.priceMode))) return null;
  const priceCents = typeof row.priceCents === "number" ? row.priceCents : null;
  if (row.priceMode === "fixed" && priceCents === null) return null;
  return {
    id,
    minutes: row.minutes,
    placeId,
    priceMode: row.priceMode as PriceMode,
    priceCents,
    approval: row.approval === "manual" ? "manual" : "auto",
    withdrawal: row.withdrawal === "leisure" || row.withdrawal === "urgent" ? row.withdrawal : "standard",
    agreed: text(row.agreed),
  };
}

/**
 * The offer `booking_offer_for` answers (raw jsonb), as the flow reads it; null when it is missing or unreadable.
 * Services without an option at a listed place are left out.
 */
export function readFlowOffer(raw: unknown): FlowOffer | null {
  const offer = record(raw);
  const timeZone = text(offer?.timeZone);
  if (!offer || !timeZone) return null;
  const places: FlowPlace[] = [];
  for (const item of Array.isArray(offer.places) ? offer.places : []) {
    const row = record(item);
    const id = text(row?.id);
    if (!row || !id || !PLACE_KINDS.includes(String(row.kind))) continue;
    places.push({ id, kind: row.kind as PlaceKind, label: text(row.label) ?? "", detail: text(row.detail), sendsLinkSelf: row.sendsLinkSelf === true, travel: row.travel === true });
  }
  const placeIds = new Set(places.map((place) => place.id));
  const services: FlowService[] = [];
  for (const item of Array.isArray(offer.services) ? offer.services : []) {
    const row = record(item);
    const id = text(row?.id);
    if (!row || !id) continue;
    const options = (Array.isArray(row.options) ? row.options : []).map(readOption).filter((option): option is FlowOption => option !== null && placeIds.has(option.placeId));
    if (options.length === 0) continue;
    services.push({
      id,
      title: text(row.title) ?? "",
      description: text(row.description),
      currency: text(row.currency) ?? "EUR",
      minNoticeMinutes: count(row.minNoticeMinutes, 0),
      maxDaysAhead: count(row.maxDaysAhead, 60),
      options,
    });
  }
  if (services.length === 0) return null;
  const rules = record(offer.rules);
  const fields = record(offer.fields);
  const legal = record(offer.legal);
  const phone = fields?.phone === "optional" || fields?.phone === "required" ? fields.phone : "off";
  return {
    displayName: text(offer.displayName) ?? "",
    avatar: text(offer.avatar),
    timeZone,
    rules: { cancelUntilMinutes: count(rules?.cancelUntilMinutes, 0), policy: text(rules?.policy), paymentNote: text(rules?.paymentNote) },
    fields: { phone, note: fields?.note === true },
    services,
    places,
    legal: { name: text(legal?.name) ?? "", address: text(legal?.address) ?? "", email: text(legal?.email) ?? "", phone: text(legal?.phone) ?? "" },
  };
}

/** The address's choices, each checked for its shape (never trusted for anything but choosing). */
export interface FlowQuery {
  service?: string;
  place?: string;
  minutes?: number;
  day?: string;
  start?: string;
  view?: "month" | "services";
  month?: string;
  tz?: "visitor";
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** A calendar date `YYYY-MM-DD` that exists, or null. */
export function flowDay(value: unknown): string | null {
  if (typeof value !== "string" || !DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

const first = (value: string | readonly string[] | undefined): string | undefined => (typeof value === "string" ? value : value?.[0]);

/** The choices of a search (Next's `searchParams` or a `URLSearchParams`). */
export function readFlowQuery(search: Readonly<Record<string, string | readonly string[] | undefined>> | URLSearchParams): FlowQuery {
  const get = (name: string) => (search instanceof URLSearchParams ? (search.get(name) ?? undefined) : first(search[name]));
  const query: FlowQuery = {};
  const service = get("service");
  if (service && GUID.test(service)) query.service = service.toLowerCase();
  const place = get("place");
  if (place && GUID.test(place)) query.place = place.toLowerCase();
  const minutes = get("minutes");
  if (minutes && /^\d{1,3}$/.test(minutes)) query.minutes = Number(minutes);
  const day = flowDay(get("day"));
  if (day) query.day = day;
  const start = get("start");
  if (start && INSTANT.test(start) && !Number.isNaN(Date.parse(start))) query.start = new Date(start).toISOString();
  const view = get("view");
  if (view === "month" || view === "services") query.view = view;
  const month = get("month");
  if (month && MONTH.test(month) && flowDay(`${month}-01`)) query.month = month;
  if (get("tz") === "visitor") query.tz = "visitor";
  return query;
}

/** The flow's public address with these choices: `/<username>/termin?…` (and `lang` when the key names one). */
export function flowHref(username: string, lang: FlowLang | null, query: FlowQuery): string {
  const params = new URLSearchParams();
  if (query.service) params.set("service", query.service);
  if (query.place) params.set("place", query.place);
  if (query.minutes !== undefined) params.set("minutes", String(query.minutes));
  if (query.day) params.set("day", query.day);
  if (query.start) params.set("start", query.start);
  if (query.view) params.set("view", query.view);
  if (query.month) params.set("month", query.month);
  if (query.tz) params.set("tz", query.tz);
  if (lang) params.set("lang", lang);
  const search = params.toString();
  return `/${username}/termin${search ? `?${search}` : ""}`;
}

/** Where the visitor is: 0 Leistung, 1 Zeit, 2 Angaben. */
export type FlowStep = 0 | 1 | 2;

export interface FlowChoice {
  step: FlowStep;
  service: FlowService | null;
  /** The service's places, in the offer's order. */
  places: FlowPlace[];
  place: FlowPlace | null;
  /** The durations offered at the chosen place, shortest first. */
  durations: number[];
  option: FlowOption | null;
  /** Step 1 is done by itself (one service): shown done, never renumbered. */
  oneService: boolean;
}

/** The service's places in the offer's order. */
export const placesOf = (offer: FlowOffer, service: FlowService): FlowPlace[] => offer.places.filter((place) => service.options.some((option) => option.placeId === place.id));

/** The durations of a service at a place, shortest first. */
export const durationsAt = (service: FlowService, placeId: string): number[] =>
  [...new Set(service.options.filter((option) => option.placeId === placeId).map((option) => option.minutes))].toSorted((a, b) => a - b);

/**
 * What the address's choices resolve to. A service the offer no longer has, a place the service is not offered at or
 * a duration the place does not have falls back to the first that is (a place keeps the day; a duration not offered at
 * the chosen place becomes that place's first, never a silent change of place).
 */
export function resolveFlow(offer: FlowOffer, query: FlowQuery): FlowChoice {
  const oneService = offer.services.length === 1;
  const service = offer.services.find((item) => item.id === query.service) ?? (oneService ? (offer.services[0] ?? null) : null);
  if (!service || query.view === "services") {
    return { step: 0, service, places: service ? placesOf(offer, service) : [], place: null, durations: [], option: null, oneService };
  }
  const places = placesOf(offer, service);
  const place = places.find((item) => item.id === query.place) ?? places[0] ?? null;
  const durations = place ? durationsAt(service, place.id) : [];
  const minutes = query.minutes !== undefined && durations.includes(query.minutes) ? query.minutes : durations[0];
  const option = service.options.find((item) => item.placeId === place?.id && item.minutes === minutes) ?? null;
  return { step: option && query.start ? 2 : 1, service, places, place, durations, option, oneService };
}

/** The query that stands for a resolved choice (what every later link keeps). */
export function choiceQuery(choice: FlowChoice, query: FlowQuery): FlowQuery {
  const kept: FlowQuery = {};
  if (choice.service) kept.service = choice.service.id;
  if (choice.place) kept.place = choice.place.id;
  if (choice.option) kept.minutes = choice.option.minutes;
  if (query.day) kept.day = query.day;
  if (query.tz) kept.tz = query.tz;
  return kept;
}

/** A service card's address: on to step 2, and with one option straight on with its place and minutes. */
export function serviceQuery(service: FlowService): FlowQuery {
  const only = service.options.length === 1 ? service.options[0] : undefined;
  return only ? { service: service.id, place: only.placeId, minutes: only.minutes } : { service: service.id };
}

/** A place link's choices: the day stays, the duration stays when the place offers it, else the place's first. */
export function placeQuery(choice: FlowChoice, query: FlowQuery, place: FlowPlace): FlowQuery {
  const durations = choice.service ? durationsAt(choice.service, place.id) : [];
  const minutes = durations.includes(choice.option?.minutes ?? -1) ? choice.option?.minutes : durations[0];
  return { ...choiceQuery(choice, query), place: place.id, ...(minutes === undefined ? {} : { minutes }) };
}

/** The offer holds an appointment with a price: steps 1 and 2 then say how it is paid (§ 312j (1) BGB). */
export const hasPaid = (offer: FlowOffer): boolean => offer.services.some((service) => service.options.some((option) => option.priceMode !== "free"));

/** The § 312j words of the step-3 button (ADR 0110 §8's table): by price and approval. */
export type SubmitWord = "book" | "request" | "bookPaid" | "requestPaid";

export function submitWord(option: Pick<FlowOption, "priceMode" | "approval">): SubmitWord {
  const paid = option.priceMode !== "free";
  if (option.approval === "manual") return paid ? "requestPaid" : "request";
  return paid ? "bookPaid" : "book";
}

/** Video and phone are booked across zones: their step 2 names the zone even without JavaScript (§6). */
export const remoteKind = (kind: PlaceKind | undefined): boolean => kind === "video" || kind === "phone";
