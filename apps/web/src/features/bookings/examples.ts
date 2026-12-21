import type { Page } from "@linkyo/blocks";

import type { AvailabilityRows, EngineOption } from "@/features/bookings/slots";
import { addDays, wallToInstant, type Day } from "@/lib/time/zoned";

import { isoWeekday } from "./week";

/**
 * The example flows (ADR 0110 §16, plan B4 item 3): `/<locale>/p/<slug>/termin` for the four example pages that already
 * carry a booking action (Moritz Albrecht, Coach Yara, Mira Sol, Sarah Neumann). Each runs the real three steps on a
 * fictional offer in the page's own language (the flow translates nothing a creator wrote) and on fictional hours: the
 * weekly hours below, closed over Christmas and New Year, with a few times taken on every day and one day in eleven
 * fully booked, all computed from the dates asked for, so the example never runs out of times. Nothing here is stored
 * and nothing reaches the database.
 *
 * `offer` has the shape `booking_offer_for` answers (read by `readFlowOffer`), `rows` the shape `booking_availability`
 * answers (read by the slot engine), so the example's steps are the flow's own.
 */

export const EXAMPLE_FLOW_SLUGS = ["moritz-albrecht", "coach-yara", "mira-sol", "sarah-neumann"] as const;
export type ExampleFlowSlug = (typeof EXAMPLE_FLOW_SLUGS)[number];

export const isExampleFlow = (slug: string): slug is ExampleFlowSlug => (EXAMPLE_FLOW_SLUGS as readonly string[]).includes(slug);

/** The example flow's address: `/<locale>/p/<slug>/termin`. */
export const exampleFlowHref = (slug: ExampleFlowSlug, locale: string) => `/${locale}/p/${slug}/termin`;

/** The path of each example's own booking link under `https://example.com/<slug>/` (features/examples/catalog-*.ts). */
const OWN_BOOKING_PATHS: Readonly<Record<ExampleFlowSlug, string>> = {
  "moritz-albrecht": "termin",
  "coach-yara": "coaching",
  "mira-sol": "book",
  "sarah-neumann": "termin",
};

/**
 * An example page whose own booking link (its "… buchen" / "Book …" row to `example.com/<slug>/<path>`) leads to its
 * example flow instead, so a visitor of `/<locale>/p/<slug>` reaches the flow in one tap. Call it only with bookings on:
 * with them off the page stays exactly as it is (SA-7). Any other page is answered unchanged.
 */
export function withExampleFlowLink(page: Page, slug: string, locale: string): Page {
  if (!isExampleFlow(slug)) return page;
  const own = `https://example.com/${slug}/${OWN_BOOKING_PATHS[slug]}`;
  if (!page.blocks.some((block) => block.type === "link" && block.url === own)) return page;
  const href = exampleFlowHref(slug, locale);
  return { ...page, blocks: page.blocks.map((block) => (block.type === "link" && block.url === own ? { ...block, url: href } : block)) };
}

type Kind = "studio" | "visit" | "video" | "phone";
type Mode = "free" | "fixed" | "from" | "on_request";

interface ExamplePlace {
  key: string;
  kind: Kind;
  label: string;
  detail: string | null;
  /** Minutes of travel before and after (a visit). */
  travel?: number;
  approval?: "manual";
}

interface ExampleService {
  title: string;
  description: string | null;
  /** [minutes, place key, price mode, cents]. */
  options: [number, string, Mode, number | null][];
}

interface ExampleSpec {
  /** The example's number: the first hex digit of its ids. */
  n: number;
  timeZone: string;
  currency: string;
  minNoticeMinutes: number;
  cancelUntilMinutes: number;
  phone: "off" | "optional" | "required";
  note: boolean;
  legal: { name: string; address: string; email: string };
  /** ISO weekday → ranges in minutes of the local day. */
  hours: Record<number, [number, number][]>;
  places: ExamplePlace[];
  services: ExampleService[];
}

const MAX_DAYS_AHEAD = 60;
const STEP_MINUTES = 30;

const WEEKDAYS = (days: number[], ranges: [number, number][]) => Object.fromEntries(days.map((day) => [day, ranges]));

const SPECS: Record<ExampleFlowSlug, ExampleSpec> = {
  "moritz-albrecht": {
    n: 1,
    timeZone: "Europe/Berlin",
    currency: "EUR",
    minNoticeMinutes: 120,
    cancelUntilMinutes: 1440,
    phone: "optional",
    note: true,
    legal: { name: "Moritz Albrecht", address: "Beispielstraße 12, 10115 Berlin", email: "kanzlei@example.com" },
    hours: WEEKDAYS([1, 2, 3, 4, 5], [[540, 780], [840, 1080]]),
    places: [
      { key: "video", kind: "video", label: "Video", detail: null },
      { key: "office", kind: "studio", label: "Kanzlei", detail: "Beispielstraße 12, 10115 Berlin" },
    ],
    services: [
      { title: "Erstberatung", description: "Ihr Anliegen in 30 Minuten: Fristen, Chancen und die nächsten Schritte.", options: [[30, "video", "fixed", 9000]] },
      {
        title: "Arbeitsvertrag besprechen",
        description: "Wir gehen Ihren Vertrag gemeinsam durch, Punkt für Punkt.",
        options: [
          [45, "video", "fixed", 19000],
          [45, "office", "fixed", 19000],
        ],
      },
      {
        title: "Gründung und Beteiligungen",
        description: "Gesellschaftsvertrag, Beteiligungen, erste Finanzierungsrunde.",
        options: [
          [60, "office", "on_request", null],
          [90, "office", "on_request", null],
        ],
      },
    ],
  },
  "coach-yara": {
    n: 2,
    timeZone: "Europe/London",
    currency: "GBP",
    minNoticeMinutes: 60,
    cancelUntilMinutes: 720,
    phone: "required",
    note: true,
    legal: { name: "Yara Collins", address: "1 Example Lane, London", email: "coach@example.com" },
    hours: { ...WEEKDAYS([1, 2, 3, 4, 5], [[420, 600], [1020, 1260]]), 6: [[480, 720]] },
    places: [
      { key: "video", kind: "video", label: "Video call", detail: null },
      { key: "phone", kind: "phone", label: "Phone", detail: null },
    ],
    services: [
      { title: "Free intro call", description: "Fifteen minutes to see whether we are a good fit.", options: [[15, "phone", "free", null]] },
      { title: "1:1 coaching call", description: "Your plan, your questions, your next four weeks.", options: [[45, "video", "fixed", 6500]] },
      { title: "Form check", description: "Send a video first; we fix your squat, hinge and press together.", options: [[30, "video", "fixed", 3500]] },
    ],
  },
  "mira-sol": {
    n: 3,
    timeZone: "Europe/Lisbon",
    currency: "EUR",
    minNoticeMinutes: 180,
    cancelUntilMinutes: 1440,
    phone: "off",
    note: true,
    legal: { name: "Mira Sol", address: "Rua do Exemplo 10, Lisbon", email: "hello@example.com" },
    hours: WEEKDAYS([2, 3, 4, 5, 6], [[480, 720], [960, 1200]]),
    places: [
      { key: "studio", kind: "studio", label: "Estrela Studio", detail: "Rua do Exemplo 10, Lisbon" },
      { key: "online", kind: "video", label: "Online", detail: null },
      { key: "home", kind: "visit", label: "At your place", detail: "Central Lisbon", travel: 30, approval: "manual" },
    ],
    services: [
      {
        title: "1:1 breathwork session",
        description: "A guided session for your nervous system, at the studio or online.",
        options: [
          [50, "studio", "fixed", 7000],
          [50, "online", "fixed", 6000],
        ],
      },
      { title: "Intro call", description: null, options: [[20, "online", "free", null]] },
      { title: "Private yoga at home", description: "Slow flow and breath for one or two people.", options: [[75, "home", "from", 11000]] },
    ],
  },
  "sarah-neumann": {
    n: 4,
    timeZone: "Europe/Berlin",
    currency: "EUR",
    minNoticeMinutes: 240,
    cancelUntilMinutes: 2880,
    phone: "off",
    note: true,
    legal: { name: "Sarah Neumann", address: "Beispielweg 4, 20095 Hamburg", email: "coaching@example.com" },
    hours: { ...WEEKDAYS([1, 2, 3, 4], [[540, 1020]]), 5: [[540, 780]] },
    places: [
      { key: "video", kind: "video", label: "Video", detail: null },
      { key: "practice", kind: "studio", label: "Praxis Hamburg", detail: "Beispielweg 4, 20095 Hamburg" },
    ],
    services: [
      { title: "Kennenlerngespräch", description: "Wir schauen, wo du stehst und ob wir zusammenpassen.", options: [[30, "video", "free", null]] },
      {
        title: "Coaching-Sitzung",
        description: "Eine Sitzung zu einem Thema, das dich gerade bewegt.",
        options: [
          [60, "video", "fixed", 12000],
          [90, "video", "fixed", 17000],
          [60, "practice", "fixed", 12000],
          [90, "practice", "fixed", 17000],
        ],
      },
    ],
  },
};

const hex = (value: number, width: number) => value.toString(16).padStart(width, "0");
/** A stable id of the example's parts: `<n>a000000-…-<kind><index>`, a GUID as the flow's addresses take it. */
const idOf = (n: number, kind: "a" | "b" | "c", index: number) => `${hex(n, 1)}${kind}000000-0000-4000-8000-${hex(index + 1, 12)}`;

export interface ExampleFlow {
  slug: ExampleFlowSlug;
  /** The offer as `booking_offer_for` answers it (raw, read by `readFlowOffer`). */
  offer: Record<string, unknown>;
  /** The availability rows of the local dates `fromDay` to `toDay`, as `booking_availability` answers them. */
  rows: (fromDay: Day, toDay: Day) => AvailabilityRows;
}

/** The example flow of a slug, or null. */
export function exampleFlow(slug: string, displayName: string, avatar: string | null): ExampleFlow | null {
  if (!isExampleFlow(slug)) return null;
  const spec = SPECS[slug];
  const placeIds = new Map(spec.places.map((place, index) => [place.key, idOf(spec.n, "a", index)]));
  const placeOf = new Map(spec.places.map((place) => [place.key, place]));
  const approvalOf = (key: string): "auto" | "manual" => placeOf.get(key)?.approval ?? "auto";
  let optionIndex = 0;
  const services = spec.services.map((service, index) => ({
    id: idOf(spec.n, "b", index),
    title: service.title,
    description: service.description,
    currency: spec.currency,
    minNoticeMinutes: spec.minNoticeMinutes,
    maxDaysAhead: MAX_DAYS_AHEAD,
    options: service.options.map(([minutes, place, priceMode, priceCents]) => ({
      id: idOf(spec.n, "c", optionIndex++),
      minutes,
      placeId: placeIds.get(place) ?? "",
      priceMode,
      priceCents,
      approval: approvalOf(place),
    })),
  }));
  const engine: EngineOption[] = services.flatMap((service) =>
    service.options.map((option) => {
      const travel = spec.places.find((place) => placeIds.get(place.key) === option.placeId)?.travel ?? 0;
      return { id: option.id, serviceId: service.id, minutes: option.minutes, before: travel, after: travel, minNoticeMinutes: spec.minNoticeMinutes, maxDaysAhead: MAX_DAYS_AHEAD, approval: option.approval };
    }),
  );
  const hours = Object.entries(spec.hours).flatMap(([weekday, ranges]) => ranges.map(([start, end]) => ({ weekday: Number(weekday), start, end })));
  return {
    slug,
    offer: {
      displayName,
      avatar,
      timeZone: spec.timeZone,
      rules: { cancelUntilMinutes: spec.cancelUntilMinutes, policy: null, paymentNote: null },
      fields: { phone: spec.phone, note: spec.note },
      services,
      places: spec.places.map((place) => ({
        id: placeIds.get(place.key),
        kind: place.kind,
        label: place.label,
        detail: place.detail,
        sendsLinkSelf: false,
        travel: (place.travel ?? 0) > 0,
      })),
      legal: spec.legal,
    },
    rows: (fromDay, toDay) => ({
      timeZone: spec.timeZone,
      holidayRegion: null,
      slotStepMinutes: STEP_MINUTES,
      dailyCap: null,
      hours,
      overrides: [],
      timeOff: [],
      holidays: closedDays(addDays(fromDay, -1), addDays(toDay, 1)),
      bookings: takenTimes(spec, addDays(fromDay, -1), addDays(toDay, 1)),
      counts: [],
      options: engine,
    }),
  };
}

/** The days every example is closed (Christmas Eve to Boxing Day, New Year's Eve and Day), whatever the year. */
const CLOSED = ["12-24", "12-25", "12-26", "12-31", "01-01"];

/** The closed days among the local dates `fromDay` to `toDay`. */
function closedDays(fromDay: Day, toDay: Day): AvailabilityRows["holidays"] {
  const days: { day: Day; name: string; partial: boolean; closed: boolean }[] = [];
  for (let day = fromDay; day <= toDay; day = addDays(day, 1)) if (CLOSED.includes(day.slice(5))) days.push({ day, name: "", partial: false, closed: true });
  return days;
}

/** The days since 1970 of a local date: the seed of its fictional bookings. */
const dayNumber = (day: Day) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/**
 * The fictional bookings of the local dates `fromDay` to `toDay`: on one day in eleven every range is taken (the day
 * shows "ausgebucht"), on the others about one hour in four, the same hours on every read of the same date.
 */
function takenTimes(spec: ExampleSpec, fromDay: Day, toDay: Day): AvailabilityRows["bookings"] {
  const taken: { start: string; end: string; before: number; after: number }[] = [];
  for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
    const seed = dayNumber(day);
    const ranges = spec.hours[isoWeekday(day)] ?? [];
    const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
    const at = (minute: number) => {
      const wall = wallToInstant(spec.timeZone, year, month, date, Math.floor(minute / 60), minute % 60);
      return wall.status === "gap" ? null : wall.status === "overlap" ? wall.earlier : wall.instant;
    };
    const span = (from: number, to: number) => {
      const start = at(from);
      const end = at(to);
      if (start && end) taken.push({ start: start.toISOString(), end: end.toISOString(), before: 0, after: 0 });
    };
    if (seed % 11 === 3) {
      for (const [start, end] of ranges) span(start, end);
      continue;
    }
    for (const [index, [start, end]] of ranges.entries())
      for (let minute = start; minute + 60 <= end; minute += 60) if ((seed * 7 + minute / 60 + index * 3) % 4 === 0) span(minute, minute + 60);
  }
  return taken;
}
