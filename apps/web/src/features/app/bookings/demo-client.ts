"use client";

import { EMAIL } from "@/features/bookings/email-rule";
import { HOLIDAY_REGIONS, holidayClosed, holidaysBetween } from "@/features/bookings/holidays";
import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { slotEngine, type AvailabilityRows, type EngineOption } from "@/features/bookings/slots";
import { isoWeekday } from "@/features/bookings/week";
import { WITHDRAW_ZONE } from "@/features/bookings/withdraw-until";
import { AVV_NEWEST } from "@/features/legal/avv-versions";
import { NOTICE_VERSION, type Trader } from "@/features/legal/visitor-withdrawal";
import { addDays, dayIn, startOfDayIn, wallToInstant, type Day } from "@/lib/time/zoned";

import { calendarLabel, MAX_LABEL, readCalendarAddress } from "./calendar-address";
import { hasPhone } from "./legal-phone";
import { defaultSettings } from "./read";
import { validReminders } from "./reminder-choice";
import {
  BookingsError,
  MAX_CALENDARS,
  type AddInput,
  type Agreement,
  type BookingDayStats,
  type BookingDetail,
  type BookingEvent,
  type BookingMail,
  type BookingRow,
  type BookingsClient,
  type BookingSettings,
  type BookingsState,
  type BusySpan,
  type CalendarConnection,
  type CalendarData,
  type ExportRow,
  type GateReason,
  type MoveInput,
  type Offer,
  type OwnerLocale,
  type OwnerWarning,
  type PaidReason,
  type SaveAnswer,
  type TimeOff,
  type Withdrawal,
} from "./types";

/*
 * The demo's Buchungen (ADR 0110 §14): the same rules as the database, on a sample account kept in this browser
 * (local storage, one key per demo account), so a booking added in one tab appears in another on its next read, as
 * the real place does. Nothing leaves the browser: no e-mail is sent, so every e-mail reads "Wartet" (or "Ersetzt" once a
 * change replaced it), never a state only a mail service can give. The owner's own rules
 * are the database's (§5): only the overlap and the buffers are hard (the slot engine's `taken`), the rest are warnings
 * unless confirmed. The sample starts from the moment the demo first opens Buchungen, in Berlin.
 */

const ZONE = "Europe/Berlin";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The demo's processing agreement: accepted and current, so the gate shows nothing about it until switched. */
const DEMO_DPA = AVV_NEWEST;
const OWNER_EMAIL_DAY_CAP = 5;

interface DemoBooking extends Omit<BookingDetail, "mails" | "events" | "noShows" | "agreement"> {
  events: BookingEvent[];
  mails: BookingMail[];
  visitorKey: string | null;
  /** Kept when its details and e-mails are deleted: Statistik still counts it as confirmed (`confirmed_at`). */
  wasConfirmed?: boolean;
}

/** A calendar of the demo: its address is not kept, only a mark that tells the same address again. */
interface DemoCalendar extends Omit<CalendarConnection, "stale"> {
  mark: string;
}

interface DemoData {
  version: 1;
  settings: BookingSettings;
  dpaAccepted: string | null;
  /** When, and when the health question was answered: a sample stored before either was kept has none. */
  dpaAcceptedAt?: string;
  healthAnsweredAt?: string;
  notify: { address: string | null; verified: boolean; code: string | null; expiresAt: string | null };
  places: Offer["places"];
  services: Offer["services"];
  calendar: CalendarData;
  bookings: DemoBooking[];
  /** What was agreed for its paid bookings, and the declarations of withdrawal. */
  agreements: Agreement[];
  withdrawals: Withdrawal[];
  ownerMails: string[];
  seq: number;
  calendars: DemoCalendar[];
  /** When calendars were added: ten within 24 hours at most, removed ones too. */
  calendarAdds: string[];
}

/** The sample's words, in the dashboard's language. */
const SEED: Record<OwnerLocale, { services: [string, string][]; places: [string, string, string]; area: string; studio: string; timeOff: string; names: string[]; note: string; payment: string; unsure: string; early: string; address: string }> = {
  de: {
    services: [
      ["Erstgespräch", "Wir lernen uns kennen und klären, was du brauchst."],
      ["Beratung", "Eine Stunde für deine Fragen, im Studio oder per Video."],
      ["Hausbesuch", "Ich komme zu dir, in Berlin-Mitte und Umgebung."],
    ],
    places: ["Studio", "Video", "Hausbesuch"],
    area: "bis 10 km um Berlin-Mitte",
    studio: "Kastanienallee 12, 10435 Berlin",
    timeOff: "Fortbildung",
    names: ["Lea Brandt", "Jonas Meier", "Sara Haddad", "Tom Becker", "Nora Weiss", "Yusuf Kaya", "Mia Schulz", "Ali Rahman"],
    note: "Bitte klingeln bei Meier, 2. Stock.",
    payment: "Vor Ort bar oder mit Karte, bei Video per Überweisung.",
    unsure: "Termin am Montag, gebucht letzte Woche",
    early: "Ich verlange ausdrücklich und stimme zu, dass {name} mit der Leistung am vereinbarten Termin beginnt, auch wenn die Widerrufsfrist dann noch läuft. Mir ist bekannt, dass mein Widerrufsrecht erlischt, wenn {name} die Leistung vollständig erbracht hat.",
    address: "Lindenstraße 4, 10969 Berlin",
  },
  en: {
    services: [
      ["First call", "We get to know each other and see what you need."],
      ["Consultation", "An hour for your questions, at the studio or by video."],
      ["Home visit", "I come to you, in central Berlin and nearby."],
    ],
    places: ["Studio", "Video", "Home visit"],
    area: "up to 10 km around Berlin-Mitte",
    studio: "Kastanienallee 12, 10435 Berlin",
    timeOff: "Training",
    names: ["Lea Brandt", "Jonas Meier", "Sara Haddad", "Tom Becker", "Nora Weiss", "Yusuf Kaya", "Mia Schulz", "Ali Rahman"],
    note: "Please ring at Meier, 2nd floor.",
    payment: "On site in cash or by card, for video by bank transfer.",
    unsure: "The appointment on Monday, booked last week",
    early: "I expressly request and agree that {name} starts the service at the agreed appointment, even if the withdrawal period is still running then. I know that my right of withdrawal ends once {name} has fully provided the service.",
    address: "Lindenstraße 4, 10969 Berlin",
  },
  ar: {
    services: [
      ["مكالمة تعارف", "نتعرف على بعضنا ونرى ما تحتاج إليه."],
      ["استشارة", "ساعة لأسئلتك، في الاستوديو أو عبر الفيديو."],
      ["زيارة منزلية", "آتي إليك في وسط برلين وما حوله."],
    ],
    places: ["الاستوديو", "فيديو", "زيارة منزلية"],
    area: "حتى 10 كم حول وسط برلين",
    studio: "Kastanienallee 12, 10435 Berlin",
    timeOff: "تدريب",
    names: ["ليلى منصور", "عمر خليل", "سارة حداد", "طارق ناصر", "مريم عادل", "يوسف كايا", "نور سالم", "علي رحمن"],
    note: "يرجى الرنين عند خليل، الطابق الثاني.",
    payment: "في المكان نقدًا أو بالبطاقة، ولمكالمات الفيديو بتحويل بنكي.",
    unsure: "موعد يوم الإثنين، حُجز الأسبوع الماضي",
    early: "أطلب صراحةً وأوافق على أن يبدأ تقديم الخدمة من جهة {name} في الموعد المتفق عليه، حتى لو كانت مدة الانسحاب ما زالت سارية حينها. وأعلم أن حقي في الانسحاب ينتهي عندما تُقدَّم الخدمة كاملةً من جهة {name}.",
    address: "Lindenstraße 4, 10969 Berlin",
  },
};

let idCounter = 0;
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `demo-${Date.now().toString(36)}-${(idCounter++).toString(36)}`);
const iso = (time: number) => new Date(time).toISOString();

/** A typed text, trimmed; nothing for an empty one. */
const textOrNull = (value: string | null | undefined): string | null => {
  const text = value?.trim() ?? "";
  return text.length > 0 ? text : null;
};

/** A wall clock on a local date (in Berlin, or in another zone), as an instant. */
function at(day: Day, hour: number, minute = 0, zone: string = ZONE): number {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  const wall = wallToInstant(zone, year, month, date, hour, minute);
  return (wall.status === "overlap" ? wall.earlier : wall.instant).getTime();
}

/** The database's alphabet (`booking_reference_new`): Crockford's base 32, "LY-" and six characters. */
const REFERENCE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function reference(): string {
  let out = "LY-";
  for (let index = 0; index < 6; index++) out += REFERENCE_ALPHABET[Math.floor(Math.random() * REFERENCE_ALPHABET.length)] ?? "0";
  return out;
}

/** The first moment after the right to withdraw, as `booking_withdraw_until`: 14 days, on to the next day that is a working day in every state. */
function withdrawUntil(contractAt: number): string {
  let day = addDays(dayIn(WITHDRAW_ZONE, new Date(contractAt)), BOOKING_LIMITS.withdrawDays);
  while (isoWeekday(day) > 5 || HOLIDAY_REGIONS.some((region) => holidaysBetween(region, day, day).length > 0)) day = addDays(day, 1);
  return startOfDayIn(WITHDRAW_ZONE, addDays(day, 1)).toISOString();
}

/** The sample's trader where the account has no legal notice to read. */
const DEMO_TRADER: Trader = { name: "Mila Aurel", address: "Kastanienallee 12, 10435 Berlin", phone: "+49 30 1234567", email: "mila@example.com" };

/** The sample account, from `now` (Berlin): eight bookings around today, a week of hours with a lunch break, one time off, two declarations of withdrawal. */
export function seedDemo(locale: OwnerLocale, now: number, trader: Trader = DEMO_TRADER): DemoData {
  const words = SEED[locale];
  const today = dayIn(ZONE, new Date(now));
  const studio = newId();
  const video = newId();
  const visit = newId();
  const places: Offer["places"] = [
    { id: studio, kind: "studio", label: words.places[0], detail: words.studio, travelBefore: 0, travelAfter: 0, approval: null },
    { id: video, kind: "video", label: words.places[1], detail: null, travelBefore: 0, travelAfter: 0, approval: null },
    { id: visit, kind: "visit", label: words.places[2], detail: words.area, travelBefore: 20, travelAfter: 20, approval: "manual" },
  ];
  const first = { id: newId(), minutes: 30, placeId: video, priceMode: "free" as const, priceCents: null };
  const talkStudio = { id: newId(), minutes: 60, placeId: studio, priceMode: "fixed" as const, priceCents: 9000 };
  const talkVideo = { id: newId(), minutes: 60, placeId: video, priceMode: "fixed" as const, priceCents: 8000 };
  const home = { id: newId(), minutes: 90, placeId: visit, priceMode: "fixed" as const, priceCents: 12000 };
  const services: Offer["services"] = [
    { id: newId(), title: words.services[0]?.[0] ?? "", description: words.services[0]?.[1] ?? "", currency: "EUR", bufferBefore: 0, bufferAfter: 0, minNoticeMinutes: null, maxDaysAhead: null, approval: null, active: true, withdrawal: "standard", options: [first] },
    { id: newId(), title: words.services[1]?.[0] ?? "", description: words.services[1]?.[1] ?? "", currency: "EUR", bufferBefore: 0, bufferAfter: 15, minNoticeMinutes: null, maxDaysAhead: null, approval: null, active: true, withdrawal: "standard", options: [talkStudio, talkVideo] },
    { id: newId(), title: words.services[2]?.[0] ?? "", description: words.services[2]?.[1] ?? "", currency: "EUR", bufferBefore: 0, bufferAfter: 0, minNoticeMinutes: null, maxDaysAhead: null, approval: null, active: true, withdrawal: "standard", options: [home] },
  ];
  const hours = [1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, start: 9 * 60, end: 12 * 60 },
    { weekday, start: 13 * 60, end: 18 * 60 },
  ]);
  const offDay = addDays(today, 11);
  const calendar: CalendarData = { hours, overrides: [], timeOff: [{ id: newId(), label: words.timeOff, fromDay: offDay, toDay: offDay }], holidayOverrides: [] };
  const settings: BookingSettings = { ...defaultSettings(), enabled: true, holidayRegion: "DE-BE", healthAnswer: "no", paymentNote: words.payment, ownerLocale: locale, revision: 1 };
  const names = words.names;
  const serviceOf = (option: { id: string }) => services.find((service) => service.options.some((entry) => entry.id === option.id));
  const make = (input: {
    name: number;
    option: { id: string; minutes: number; placeId: string; priceMode: BookingRow["priceMode"]; priceCents: number | null };
    start: number;
    status: BookingRow["status"];
    source?: "visitor" | "owner";
    email?: boolean;
    phone?: string;
    zone?: string;
    address?: string;
    note?: string;
    expiresAt?: number;
    createdAt?: number;
  }): DemoBooking => {
    const place = places.find((entry) => entry.id === input.option.placeId);
    const service = serviceOf(input.option);
    const name = names[input.name] ?? "";
    const email = input.email === false ? null : `${name.normalize("NFKD").replace(/[^\w]+/g, ".").replace(/^\.|\.$/g, "").toLowerCase() || "gast"}@example.com`;
    const created = input.createdAt ?? Math.min(now - 2 * 24 * HOUR, input.start - 24 * HOUR);
    const source = input.source ?? "visitor";
    const events: BookingEvent[] = [{ at: iso(created), actor: source, action: "created", oldStartsAt: null, newStartsAt: iso(input.start) }];
    if (input.status === "cancelled_visitor") events.push({ at: iso(Math.min(now, input.start) - 6 * HOUR), actor: "visitor", action: "cancelled", oldStartsAt: iso(input.start), newStartsAt: null });
    const mails: BookingMail[] =
      email === null
        ? []
        : [{ id: newId(), kind: input.status === "requested" ? "request_received" : "confirmation", recipient: "visitor", state: "queued", delivery: null, sequence: 0, createdAt: iso(created), expiresAt: iso(input.start), dueAt: iso(created), sentAt: null }];
    return {
      id: newId(),
      reference: reference(),
      status: input.status,
      source,
      startsAt: iso(input.start),
      endsAt: iso(input.start + input.option.minutes * MINUTE),
      minutes: input.option.minutes,
      serviceTitle: service?.title ?? "",
      placeKind: place?.kind ?? "studio",
      placeLabel: place?.label ?? "",
      priceMode: input.option.priceMode,
      priceCents: input.option.priceCents,
      currency: "EUR",
      visitorName: name,
      visitorEmail: email,
      visitorPhone: input.phone ?? null,
      flagged: false,
      expiresAt: input.expiresAt === undefined ? null : iso(input.expiresAt),
      createdAt: iso(created),
      serviceId: service?.id ?? null,
      optionId: input.option.id,
      placeDetail: place?.kind === "video" ? null : (place?.detail ?? null),
      visitorAddress: input.address ?? null,
      visitorNote: input.note ?? null,
      visitorTimeZone: input.zone ?? ZONE,
      visitorLocale: locale,
      cancelReason: null,
      sequence: 0,
      reschedules: 0,
      mailed: email !== null,
      events,
      mails,
      visitorKey: email,
    };
  };
  const soon = Math.ceil((now + 90 * MINUTE) / (30 * MINUTE)) * 30 * MINUTE;
  const started = Math.floor((now - 20 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
  const tomorrow = addDays(today, 1);
  const bookings: DemoBooking[] = [
    make({ name: 0, option: talkStudio, start: soon, status: "confirmed", phone: "+49 30 1234567" }),
    make({ name: 6, option: talkStudio, start: started, status: "confirmed", createdAt: now - 3 * 24 * HOUR }),
    make({ name: 1, option: home, start: at(tomorrow, 10), status: "requested", phone: "+49 170 5550101", address: words.address, note: words.note, expiresAt: now + 20 * HOUR, createdAt: now - 2 * HOUR }),
    make({ name: 7, option: talkVideo, start: at(addDays(today, 2), 15), status: "requested", expiresAt: now + 10 * MINUTE, createdAt: now - 23 * HOUR - 50 * MINUTE }),
    make({ name: 2, option: first, start: at(addDays(today, 3), 14), status: "confirmed", zone: "Asia/Dubai" }),
    make({ name: 3, option: talkStudio, start: at(addDays(today, 9), 11), status: "confirmed", source: "owner", email: false, phone: "+49 30 7654321" }),
    make({ name: 4, option: talkStudio, start: at(addDays(today, -1), 16), status: "confirmed", createdAt: now - 6 * 24 * HOUR }),
    make({ name: 5, option: talkVideo, start: at(addDays(today, -3), 11), status: "cancelled_visitor", createdAt: now - 8 * 24 * HOUR }),
  ];
  // Every paid appointment a visitor booked has its agreement; a request has no contract yet.
  const agreements = bookings.flatMap((booking): Agreement[] => {
    if (booking.source !== "visitor" || booking.priceMode !== "fixed") return [];
    const contract = booking.status === "requested" ? null : booking.createdAt;
    const description = services.find((service) => service.id === booking.serviceId)?.description;
    return [
      {
        id: newId(),
        bookingId: booking.id,
        reference: booking.reference,
        username: "",
        serviceTitle: booking.serviceTitle,
        serviceDescription: description === "" ? null : (description ?? null),
        place: booking.placeLabel,
        minutes: booking.minutes,
        priceCents: booking.priceCents ?? 0,
        currency: booking.currency,
        startsAt: booking.startsAt,
        withdrawal: "standard",
        trader,
        terms: { policy: settings.policy, paymentNote: settings.paymentNote, cancelUntilMinutes: settings.cancelUntilMinutes },
        noticeVersion: NOTICE_VERSION,
        earlyText: words.early.replaceAll("{name}", trader.name),
        earlyAt: booking.createdAt,
        locale,
        visitorName: booking.visitorName ?? "",
        visitorEmail: booking.visitorEmail ?? "",
        agreedAt: booking.createdAt,
        contractAt: contract,
        withdrawUntil: contract === null ? null : withdrawUntil(Date.parse(contract)),
        withdrawnAt: null,
      },
    ];
  });
  const refundBy = (received: string) => addDays(dayIn(WITHDRAW_ZONE, new Date(received)), BOOKING_LIMITS.withdrawDays);
  const withdrawals: Withdrawal[] = [];
  // The cancelled one was cancelled by its withdrawal; the other declaration names no booking for sure.
  const withdrawn = bookings.find((booking) => booking.status === "cancelled_visitor");
  const received = withdrawn?.events.find((event) => event.action === "cancelled")?.at;
  if (withdrawn && received !== undefined) {
    withdrawn.events.push({ at: received, actor: "visitor", action: "withdrawn", oldStartsAt: null, newStartsAt: null });
    // The e-mails of a withdrawal hang on no booking, so its list has none (booking_notifications, `bookingless_kinds`).
    withdrawn.mails = withdrawn.mails.map((mail): BookingMail => ({ ...mail, state: "superseded" }));
    for (const agreement of agreements) if (agreement.bookingId === withdrawn.id) agreement.withdrawnAt = received;
    withdrawals.push({
      id: newId(), receivedAt: received, name: withdrawn.visitorName ?? "", contract: withdrawn.reference, email: withdrawn.visitorEmail ?? "", reference: withdrawn.reference, bookingId: withdrawn.id,
      serviceTitle: withdrawn.serviceTitle, startsAt: withdrawn.startsAt, sure: true, outcome: "cancelled", right: "standard", refundBy: refundBy(received), doneAt: null,
    });
  }
  const lately = iso(now - 3 * HOUR);
  withdrawals.push({
    id: newId(), receivedAt: lately, name: names[6] ?? "", contract: words.unsure, email: "mia.s@example.org", reference: null, bookingId: null,
    serviceTitle: null, startsAt: null, sure: false, outcome: "unmatched", right: null, refundBy: refundBy(lately), doneAt: null,
  });
  return { version: 1, settings, dpaAccepted: DEMO_DPA, dpaAcceptedAt: iso(now), healthAnsweredAt: iso(now), notify: { address: null, verified: false, code: null, expiresAt: null }, places, services, calendar, bookings, agreements, withdrawals, ownerMails: [], seq: 0, calendars: [], calendarAdds: [] };
}

type Newer = "calendars" | "calendarAdds" | "agreements" | "withdrawals";
/** A sample stored before the calendars and the withdrawals existed has none, and their settings' defaults; its "from" price is the price. */
const upgraded = (data: Omit<DemoData, Newer> & Partial<DemoData>): DemoData => ({
  ...data,
  services: data.services.map((service) => ({
    ...service,
    withdrawal: (service as Partial<typeof service>).withdrawal ?? "standard",
    options: service.options.map((option) => (option.priceMode === "from" ? { ...option, priceMode: "fixed" as const } : option)),
  })),
  agreements: data.agreements ?? [],
  withdrawals: data.withdrawals ?? [],
  settings: { ...defaultSettings(), ...data.settings },
  calendars: data.calendars ?? [],
  calendarAdds: data.calendarAdds ?? [],
});

const dpaAccepted = (data: DemoData): boolean => data.dpaAccepted === DEMO_DPA;
const healthAnswered = (data: DemoData): boolean => data.settings.healthAnswer === "no";

/** An own entry and a calendar wait for the contract and the health answer "no", the contract first (ADR 0110 §17). */
function needAgreement(data: DemoData): void {
  if (!dpaAccepted(data)) throw new BookingsError("agreement", "dpa");
  if (!healthAnswered(data)) throw new BookingsError("agreement", "health");
}

const LIVE: readonly BookingRow["status"][] = ["pending_code", "requested", "confirmed"];
const storageKey = (account: string) => `linkyo.demoBookings.${account}`;

/** An account that has not set bookings up yet: no services, places, hours or bookings, switched off, no AVV. */
export function emptyDemo(locale: OwnerLocale): DemoData {
  return {
    version: 1,
    settings: { ...defaultSettings(), ownerLocale: locale },
    dpaAccepted: null,
    notify: { address: null, verified: false, code: null, expiresAt: null },
    places: [],
    services: [],
    calendar: { hours: [], overrides: [], timeOff: [], holidayOverrides: [] },
    bookings: [],
    agreements: [],
    withdrawals: [],
    ownerMails: [],
    seq: 0,
    calendars: [],
    calendarAdds: [],
  };
}

/**
 * A demo account that chose "Buchungen über Linkyo annehmen" in the welcome flow starts from nothing, so the setup is
 * the real one (plan B6 item 7); any other demo account gets the sample to look around in when it first opens Buchungen.
 * The account is new: what is stored already is the sample the welcome flow's preview read into being (every first read
 * seeds it), so it is replaced.
 */
export function startEmptyDemo(account: string, locale: OwnerLocale, storage: Storage | null = typeof window === "undefined" ? null : window.localStorage): void {
  try {
    storage?.setItem(storageKey(account), JSON.stringify(emptyDemo(locale)));
  } catch {
    // Storage blocked: the demo shows its sample.
  }
}

/** The job reads every calendar each quarter of an hour; 30 minutes without a good read make it stale. */
const READ_EVERY = 15 * MINUTE;
const STALE_AFTER = 30 * MINUTE;
const READ_BREAK = MINUTE;
const ADDS_A_DAY = 10;
const DEMO_EVENTS = 12;

/** A calendar whose host contains "fail" answers its first read and none after it, so the demo can show the stale note. */
const answers = (calendar: DemoCalendar) => !calendar.host.includes("fail") || calendar.lastOkAt === null;

function readDemoCalendar(calendar: DemoCalendar, now: number): void {
  const good = answers(calendar);
  calendar.lastReadAt = iso(now);
  calendar.state = good ? "ok" : "stale";
  calendar.lastError = good ? null : "timeout";
  if (!good) return;
  calendar.lastOkAt = iso(now);
  calendar.events = DEMO_EVENTS;
}

/** The job's reads since the last one, up to `now`; none while bookings are off, as `booking_calendars_claim` (D-14). */
function runCalendarJob(data: DemoData, now: number): void {
  if (!data.settings.enabled) return;
  for (const calendar of data.calendars) {
    const last = Date.parse(calendar.lastReadAt ?? calendar.createdAt);
    const due = Math.floor((now - last) / READ_EVERY);
    if (due < 1) continue;
    readDemoCalendar(calendar, last + READ_EVERY);
    if (due > 1) readDemoCalendar(calendar, last + due * READ_EVERY);
  }
}

const isStale = (calendar: Pick<DemoCalendar, "lastOkAt" | "createdAt">, now: number) => Date.parse(calendar.lastOkAt ?? calendar.createdAt) <= now - STALE_AFTER;

/** The busy times of the demo's calendars that touch [from, to): every week a Thursday hour and a whole Saturday. */
function demoBusy(data: DemoData, from: number, to: number): BusySpan[] {
  if (!data.calendars.some((calendar) => calendar.lastOkAt !== null)) return [];
  const zone = data.settings.timeZone;
  const spans: BusySpan[] = [];
  for (let day = dayIn(zone, new Date(from)); startOfDayIn(zone, day).getTime() < to; day = addDays(day, 1)) {
    if (isoWeekday(day) === 4) spans.push({ start: iso(at(day, 16, 30, zone)), end: iso(at(day, 17, 30, zone)), allDay: false });
    if (isoWeekday(day) === 6) spans.push({ start: startOfDayIn(zone, day).toISOString(), end: startOfDayIn(zone, addDays(day, 1)).toISOString(), allDay: true });
  }
  return spans.filter((span) => Date.parse(span.end) > from && Date.parse(span.start) < to);
}

/** A short mark of an address (FNV-1a, twice): enough to tell it apart again, never the address. */
function markOf(address: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < address.length; index++) {
    a = Math.imul(a ^ address.charCodeAt(index), 0x01000193);
    b = Math.imul(b ^ address.charCodeAt(address.length - 1 - index), 0x01000193);
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

/** 64 hexadecimal characters, as the database's feed token. */
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");

function rowOf(booking: DemoBooking): BookingRow {
  const { serviceId: _service, optionId: _option, placeDetail: _detail, visitorAddress: _address, visitorNote: _note, visitorTimeZone: _zone, visitorLocale: _locale, cancelReason: _reason, sequence: _sequence, reschedules: _moves, mailed: _mailed, events: _events, mails: _mails, visitorKey: _key, wasConfirmed: _was, ...row } = booking;
  return row;
}

/**
 * Whether a booking was ever confirmed (the database's `confirmed_at`, which a cancellation keeps): it stands as one, the
 * creator accepted it, or its first e-mail was the confirmation (booked without approval).
 */
const everConfirmed = (booking: DemoBooking): boolean =>
  booking.wasConfirmed === true ||
  ["confirmed", "completed", "no_show"].includes(booking.status) || booking.events.some((event) => event.action === "accepted") || booking.mails.some((mail) => mail.kind === "confirmation");

/** The demo's client over one account's sample, kept in this browser. */
/** What the demo reads of the account's page for the gate, as my_bookings_state() reads the shown page. */
export interface DemoSite {
  /** The legal notice lacks a name, an address or a valid e-mail (`missingLegalFields`). */
  legalMissing: boolean;
  /** Settings › Sichtbarkeit paused the page. */
  paused: boolean;
  /** The legal notice, as typed. */
  notice?: Trader;
}

export function createDemoClient({
  account,
  locale,
  storage = typeof window === "undefined" ? null : window.localStorage,
  clock = () => Date.now(),
  site = () => null,
}: {
  account: string;
  locale: OwnerLocale;
  storage?: Storage | null;
  clock?: () => number;
  site?: () => DemoSite | null;
}): BookingsClient {
  let memory: DemoData | null = null;

  const load = (): DemoData => {
    try {
      const raw = storage?.getItem(storageKey(account));
      if (raw) {
        const parsed = JSON.parse(raw) as { version?: unknown };
        if (parsed.version === 1) memory = upgraded(parsed as DemoData);
      }
    } catch {
      // A broken or full storage: keep the copy in memory.
    }
    memory ??= seedDemo(locale, clock(), site()?.notice);
    return memory;
  };
  const save = (data: DemoData) => {
    memory = data;
    try {
      storage?.setItem(storageKey(account), JSON.stringify(data));
    } catch {
      // Storage full or blocked: the change lives in this tab only.
    }
  };
  /** Runs a change on the stored data (read fresh, so another tab's change is never overwritten). */
  const change = <T>(work: (data: DemoData) => T): T => {
    const data = load();
    const result = work(data);
    save(data);
    return result;
  };
  const bump = (data: DemoData, expected?: number) => {
    if (expected !== undefined && expected !== data.settings.revision) throw new BookingsError("conflict");
    data.settings.revision += 1;
    return data.settings.revision;
  };
  const find = (data: DemoData, id: string) => {
    const booking = data.bookings.find((entry) => entry.id === id);
    if (!booking) throw new BookingsError("notFound");
    return booking;
  };
  /** The tick (`bookings_tick`): requests past their expiry lapse, ended confirmed bookings are done after a day. */
  const tick = (data: DemoData) => {
    const now = clock();
    for (const booking of data.bookings) {
      if (booking.status === "requested" && booking.expiresAt !== null && Date.parse(booking.expiresAt) <= now) {
        booking.status = "expired";
        booking.events.push({ at: iso(now), actor: "system", action: "expired", oldStartsAt: null, newStartsAt: null });
      }
    }
  };

  /** The slot engine's input for this account (as booking_availability), without `except`. */
  const rows = (data: DemoData, fromDay: Day, toDay: Day, except?: string): AvailabilityRows => {
    runCalendarJob(data, clock());
    const s = data.settings;
    const placeOf = (id: string) => data.places.find((place) => place.id === id);
    const options: EngineOption[] = data.services.flatMap((service) =>
      service.options.map((option) => {
        const place = placeOf(option.placeId);
        return {
          id: option.id,
          serviceId: service.id,
          minutes: option.minutes,
          before: service.bufferBefore + (place?.travelBefore ?? 0),
          after: service.bufferAfter + (place?.travelAfter ?? 0),
          minNoticeMinutes: service.minNoticeMinutes ?? s.minNoticeMinutes,
          maxDaysAhead: service.maxDaysAhead ?? s.maxDaysAhead,
          approval: place?.approval ?? service.approval ?? s.approval,
        };
      }),
    );
    const live = data.bookings.filter((booking) => booking.id !== except && LIVE.includes(booking.status));
    const counts = new Map<Day, number>();
    for (const booking of live) {
      const day = dayIn(s.timeZone, new Date(booking.startsAt));
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    const optionOf = (id: string | null) => options.find((option) => option.id === id);
    const overrides = new Map(data.calendar.holidayOverrides.map((entry) => [entry.day, entry.open]));
    return {
      timeZone: s.timeZone,
      holidayRegion: s.holidayRegion,
      slotStepMinutes: s.slotStepMinutes,
      dailyCap: s.dailyCap,
      hours: data.calendar.hours,
      overrides: data.calendar.overrides.filter((entry) => entry.day >= addDays(fromDay, -1) && entry.day <= addDays(toDay, 1)),
      timeOff: data.calendar.timeOff.map((entry) => ("fromDay" in entry ? { fromDay: entry.fromDay, toDay: entry.toDay } : { from: entry.from, to: entry.to })),
      holidays: holidaysBetween(s.holidayRegion, addDays(fromDay, -1), addDays(toDay, 1)).map((holiday) => ({ ...holiday, closed: holidayClosed(holiday, overrides.get(holiday.day)) })),
      bookings: live.map((booking) => {
        const option = optionOf(booking.optionId);
        return { start: booking.startsAt, end: booking.endsAt, before: option?.before ?? 0, after: option?.after ?? 0 };
      }),
      busy: demoBusy(data, startOfDayIn(s.timeZone, addDays(fromDay, -1)).getTime(), startOfDayIn(s.timeZone, addDays(toDay, 2)).getTime())
        .filter((span) => s.busyAllDay || !span.allDay)
        .map(({ start, end }) => ({ start, end })),
      // Nothing reads the calendars while bookings are off, so their age closes nothing then (as booking_slot_problems).
      busyClosed: s.enabled && s.busyStale === "closed" && data.calendars.some((calendar) => isStale(calendar, clock())),
      counts: [...counts].map(([day, count]) => ({ day, count })),
      options,
    };
  };

  /** The owner's rules for a start (§5): `taken` refuses, the rest are warnings. */
  const judge = (data: DemoData, optionId: string, start: number, except?: string): OwnerWarning[] => {
    const day = dayIn(data.settings.timeZone, new Date(start));
    const engine = slotEngine(rows(data, addDays(day, -1), addDays(day, 2), except), { fromDay: addDays(day, -1), toDay: addDays(day, 2) });
    const found = engine.problems(optionId, new Date(start), new Date(clock()));
    if (found.includes("option")) throw new BookingsError("option");
    if (found.includes("taken")) throw new BookingsError("taken");
    return found.flatMap((problem): OwnerWarning[] => (problem === "option" || problem === "taken" ? [] : [problem]));
  };

  const priced = (data: DemoData) => {
    const modes = data.services.flatMap((service) => (service.active ? service.options.map((option) => option.priceMode) : []));
    return { free: modes.includes("free"), paid: modes.includes("fixed") };
  };
  /** What a paid service waits for, as my_bookings_state: the number only once the rest of the legal notice is there. */
  const paidLacks = (data: DemoData): PaidReason[] => {
    if (!priced(data).paid) return [];
    const page = site();
    const lacks: PaidReason[] = [];
    if (page?.notice && !page.legalMissing && !hasPhone(page.notice.phone)) lacks.push("phone");
    if (data.settings.paymentNote.trim() === "") lacks.push("payment");
    return lacks;
  };

  const reasons = (data: DemoData): GateReason[] => {
    const out: GateReason[] = [];
    if (!data.settings.enabled) out.push("disabled");
    const page = site();
    if (page?.paused) out.push("paused");
    if (page?.legalMissing) out.push("legal");
    if (!dpaAccepted(data)) out.push("dpa");
    if (!healthAnswered(data)) out.push("health");
    const { free, paid } = priced(data);
    if (!free && !paid) out.push("services");
    else if (!free) out.push(...paidLacks(data));
    return out;
  };

  const queueMail = (booking: DemoBooking, kind: string, now: number) => {
    booking.mails.push({ id: newId(), kind, recipient: "visitor", state: "queued", delivery: null, sequence: booking.sequence, createdAt: iso(now), expiresAt: iso(Math.max(now + HOUR, Date.parse(booking.startsAt))), dueAt: iso(now), sentAt: null });
  };

  /* eslint-disable @typescript-eslint/require-await -- the demo answers at once; `async` keeps a thrown BookingsError a
     rejection, as the real client's is */
  const client: BookingsClient = {
    mode: "demo",

    async state(): Promise<BookingsState> {
      return change((data) => {
        tick(data);
        const now = clock();
        const live = data.bookings.filter((booking) => LIVE.includes(booking.status) && Date.parse(booking.endsAt) > now);
        const why = reasons(data);
        const lacks = paidLacks(data);
        return {
          settings: { ...data.settings },
          open: why.length === 0,
          reasons: why,
          paid: { open: why.length === 0 && priced(data).paid && lacks.length === 0, reason: lacks[0] ?? null },
          dpa: { accepted: data.dpaAccepted, newest: DEMO_DPA, ok: dpaAccepted(data), graceUntil: null },
          notifyEmail: { address: data.notify.address, verified: data.notify.verified, codePending: data.notify.expiresAt !== null && Date.parse(data.notify.expiresAt) > now },
          counts: {
            requested: data.bookings.filter((booking) => booking.status === "requested").length,
            upcoming: live.length,
            flagged: live.filter((booking) => booking.flagged).length,
            holds: data.bookings.filter((booking) => booking.status === "pending_code").length,
          },
          next: live
            .filter((booking) => booking.status !== "pending_code" && Date.parse(booking.startsAt) < now + 7 * 24 * HOUR)
            .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
            .slice(0, 2)
            .map(({ id, reference, status, startsAt, endsAt, minutes, serviceTitle, placeKind, visitorName }) => ({ id, reference, status, startsAt, endsAt, minutes, serviceTitle, placeKind, visitorName })),
        };
      });
    },

    async list({ filter, search, from, to, cursor }) {
      const data = change((stored) => {
        tick(stored);
        return stored;
      });
      const now = clock();
      const needle = search?.trim().toLocaleLowerCase() ?? "";
      const ascending = filter === "upcoming" || filter === "requests";
      const picked = data.bookings
        .filter((booking) => {
          const ended = Date.parse(booking.endsAt) <= now;
          if (filter === "upcoming" && !(LIVE.includes(booking.status) && !ended)) return false;
          if (filter === "requests" && booking.status !== "requested") return false;
          if (filter === "past" && !(["confirmed", "completed", "no_show"].includes(booking.status) && ended)) return false;
          if (filter === "cancelled" && !["cancelled_visitor", "cancelled_owner", "declined", "expired"].includes(booking.status)) return false;
          if (from && booking.startsAt < from) return false;
          if (to && booking.startsAt >= to) return false;
          if (needle) {
            const haystack = [booking.visitorName, booking.visitorEmail, booking.reference, booking.serviceTitle].filter(Boolean).join(" ").toLocaleLowerCase();
            if (!haystack.includes(needle)) return false;
          }
          return true;
        })
        .sort((a, b) => (ascending ? a.startsAt.localeCompare(b.startsAt) : b.startsAt.localeCompare(a.startsAt)));
      const start = cursor ? Number(cursor) : 0;
      const page = picked.slice(start, start + 50);
      return { items: page.map(rowOf), next: start + 50 < picked.length ? String(start + 50) : null };
    },

    async span(from, to) {
      const data = load();
      return data.bookings.filter((booking) => booking.startsAt >= from && booking.startsAt < to).map(rowOf);
    },

    async detail(id) {
      const data = load();
      const booking = data.bookings.find((entry) => entry.id === id);
      if (!booking) return null;
      const noShows = data.bookings.filter((entry) => entry.id !== id && entry.status === "no_show" && booking.visitorKey !== null && entry.visitorKey === booking.visitorKey).length;
      const { visitorKey: _key, wasConfirmed: _was, ...rest } = booking;
      return { ...rest, events: [...booking.events], mails: [...booking.mails], noShows, agreement: structuredClone(data.agreements.find((entry) => entry.bookingId === id) ?? null) };
    },

    async offer() {
      const data = load();
      return { places: structuredClone(data.places), services: structuredClone(data.services) };
    },

    async calendar() {
      return structuredClone(load().calendar);
    },

    async times(booking, fromDay, toDay) {
      return rows(load(), fromDay, toDay, booking);
    },

    async add(input: AddInput): Promise<SaveAnswer> {
      return change((data) => {
        const now = clock();
        needAgreement(data);
        const start = Date.parse(input.startsAt);
        const option = data.services.flatMap((service) => service.options.map((entry) => ({ service, option: entry }))).find((entry) => entry.option.id === input.optionId);
        if (!option || Number.isNaN(start)) throw new BookingsError("option");
        const warnings = judge(data, input.optionId, start);
        if (warnings.length > 0 && !input.override) return { saved: false, warnings };
        const place = data.places.find((entry) => entry.id === option.option.placeId);
        const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
        // The owner-added e-mails of a day (§10): 5 for a new account; over it the booking stands without its e-mail.
        const today = dayIn(ZONE, new Date(now));
        const sentToday = data.ownerMails.filter((day) => day === today).length;
        const mailed = email !== null && sentToday < OWNER_EMAIL_DAY_CAP;
        if (mailed) data.ownerMails.push(today);
        const booking: DemoBooking = {
          id: newId(),
          reference: reference(),
          status: "confirmed",
          source: "owner",
          startsAt: iso(start),
          endsAt: iso(start + option.option.minutes * MINUTE),
          minutes: option.option.minutes,
          serviceTitle: option.service.title,
          placeKind: place?.kind ?? "studio",
          placeLabel: place?.label ?? "",
          priceMode: option.option.priceMode,
          priceCents: option.option.priceCents,
          currency: option.service.currency,
          visitorName: input.name.trim(),
          visitorEmail: email,
          visitorPhone: textOrNull(input.phone),
          flagged: warnings.some((warning) => warning === "hours" || warning === "time_off" || warning === "holiday"),
          expiresAt: null,
          createdAt: iso(now),
          serviceId: option.service.id,
          optionId: option.option.id,
          placeDetail: place?.kind === "video" ? null : (place?.detail ?? null),
          visitorAddress: textOrNull(input.address),
          visitorNote: textOrNull(input.note),
          visitorTimeZone: data.settings.timeZone,
          visitorLocale: input.locale ?? locale,
          cancelReason: null,
          sequence: 0,
          reschedules: 0,
          mailed,
          events: [{ at: iso(now), actor: "owner", action: "created", oldStartsAt: null, newStartsAt: iso(start) }],
          mails: [],
          visitorKey: email,
        };
        if (mailed) queueMail(booking, "confirmation", now);
        data.bookings.push(booking);
        return { saved: true, warnings, mailed, id: booking.id };
      });
    },

    async move(input: MoveInput): Promise<SaveAnswer> {
      return change((data) => {
        const now = clock();
        const booking = find(data, input.booking);
        if (booking.status !== "requested" && booking.status !== "confirmed") throw new BookingsError("state");
        const start = Date.parse(input.startsAt);
        if (booking.startsAt === iso(start) && booking.optionId === input.optionId) return { saved: true, warnings: [], mailed: false, id: booking.id };
        const option = data.services.flatMap((service) => service.options.map((entry) => ({ ...entry, serviceId: service.id }))).find((entry) => entry.id === input.optionId);
        if (!option) throw new BookingsError("option");
        // What was agreed for a paid booking stays: the service, the length and the price.
        const agreement = data.agreements.find((entry) => entry.bookingId === booking.id);
        if (agreement && (option.minutes !== booking.minutes || option.serviceId !== booking.serviceId)) throw new BookingsError("agreed");
        const warnings = judge(data, input.optionId, start, booking.id);
        if (warnings.length > 0 && !input.override) return { saved: false, warnings };
        const old = booking.startsAt;
        booking.startsAt = iso(start);
        booking.endsAt = iso(start + option.minutes * MINUTE);
        booking.minutes = option.minutes;
        booking.optionId = option.id;
        if (agreement) agreement.startsAt = booking.startsAt;
        booking.sequence += 1;
        booking.flagged = warnings.some((warning) => warning === "hours" || warning === "time_off" || warning === "holiday");
        // The creator's moves never count against the visitor's own (`reschedules` stays).
        booking.events.push({ at: iso(now), actor: "owner", action: "moved", oldStartsAt: old, newStartsAt: booking.startsAt });
        const mailed = booking.mailed && booking.visitorEmail !== null;
        if (mailed) queueMail(booking, "updated", now);
        return { saved: true, warnings, mailed, id: booking.id };
      });
    },

    // As booking_owner_cancel: the owner's words go to the person in the cancellation e-mail (B5 sends it), never into
    // the reason, which stays the visitor's; what was still waiting to go out is replaced by the cancellation.
    async cancel(id) {
      return change((data) => {
        const now = clock();
        const booking = find(data, id);
        if (!LIVE.includes(booking.status)) throw new BookingsError("state");
        booking.status = "cancelled_owner";
        booking.sequence += 1;
        booking.mails = booking.mails.map((mail) => (mail.state === "queued" ? { ...mail, state: "superseded" } : mail));
        booking.events.push({ at: iso(now), actor: "owner", action: "cancelled", oldStartsAt: booking.startsAt, newStartsAt: null });
        const mailed = booking.mailed && booking.visitorEmail !== null;
        if (mailed) queueMail(booking, "cancelled", now);
        return { mailed };
      });
    },

    async decide(id, accept) {
      return change((data) => {
        const now = clock();
        const booking = find(data, id);
        // As booking_owner_decide: only a request that has not lapsed yet (the tick may not have run).
        if (booking.status !== "requested" || booking.expiresAt === null || Date.parse(booking.expiresAt) <= now) {
          if (booking.status === "requested") {
            booking.status = "expired";
            booking.events.push({ at: iso(now), actor: "system", action: "expired", oldStartsAt: null, newStartsAt: null });
          }
          return { decided: false, mailed: false };
        }
        booking.status = accept ? "confirmed" : "declined";
        booking.expiresAt = null;
        booking.events.push({ at: iso(now), actor: "owner", action: accept ? "accepted" : "declined", oldStartsAt: null, newStartsAt: null });
        // The yes is the day of the contract, from which the right to withdraw runs.
        const agreement = data.agreements.find((entry) => entry.bookingId === booking.id);
        if (accept && agreement) {
          agreement.contractAt = iso(now);
          if (agreement.withdrawal === "standard") agreement.withdrawUntil = withdrawUntil(now);
        }
        const mailed = booking.visitorEmail !== null;
        if (mailed) queueMail(booking, accept ? "confirmation" : "declined", now);
        return { decided: true, mailed };
      });
    },

    async resend(notification) {
      change((data) => {
        const now = clock();
        const booking = data.bookings.find((entry) => entry.mails.some((mail) => mail.id === notification));
        const mail = booking?.mails.find((entry) => entry.id === notification);
        if (!booking || !mail) throw new BookingsError("notFound");
        const today = dayIn(ZONE, new Date(now));
        const resent = booking.events.filter((event) => event.action === "resent" && dayIn(ZONE, new Date(event.at)) === today).length;
        if (resent >= 3) throw new BookingsError("limit", "resend");
        booking.events.push({ at: iso(now), actor: "owner", action: "resent", oldStartsAt: null, newStartsAt: null });
        queueMail(booking, mail.kind, now);
      });
    },

    async notifyEmailStart(email) {
      change((data) => {
        const address = email.trim().toLowerCase();
        if (!EMAIL.test(address)) throw new BookingsError("invalid", "email");
        // The demo sends nothing: its code is always 123456, as the demo's sign-in code shows on screen.
        data.notify = { address, verified: false, code: "123456", expiresAt: iso(clock() + 10 * MINUTE) };
        bump(data);
      });
    },

    async noShow(id) {
      change((data) => {
        const booking = find(data, id);
        if (!(booking.status === "confirmed" || booking.status === "completed") || Date.parse(booking.startsAt) > clock()) throw new BookingsError("state");
        booking.status = "no_show";
        booking.events.push({ at: iso(clock()), actor: "owner", action: "no_show", oldStartsAt: null, newStartsAt: null });
      });
    },

    async forget(id, allOfVisitor) {
      return change((data) => {
        const booking = find(data, id);
        const now = clock();
        const targets = allOfVisitor && booking.visitorKey ? data.bookings.filter((entry) => entry.visitorKey === booking.visitorKey) : [booking];
        // A live future booking is refused: cancel it first (the visitor would lose the way to their booking).
        if (targets.some((entry) => LIVE.includes(entry.status) && Date.parse(entry.endsAt) > now)) throw new BookingsError("state");
        for (const entry of targets) {
          entry.visitorName = null;
          entry.visitorEmail = null;
          entry.visitorPhone = null;
          entry.visitorAddress = null;
          entry.visitorNote = null;
          entry.cancelReason = null;
          entry.visitorKey = null;
          entry.visitorTimeZone = null;
          // The proofs of its e-mails go too, as in booking_forget; that it was confirmed once is no personal detail.
          if (everConfirmed(entry)) entry.wasConfirmed = true;
          entry.mails = [];
          entry.mailed = false;
          entry.events.push({ at: iso(now), actor: "owner", action: "forgotten", oldStartsAt: null, newStartsAt: null });
        }
        return targets.length;
      });
    },

    async exportRows(): Promise<ExportRow[]> {
      const data = load();
      return data.bookings
        .slice()
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map((booking) => ({
          reference: booking.reference,
          status: booking.status,
          source: booking.source,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          minutes: booking.minutes,
          serviceTitle: booking.serviceTitle,
          priceMode: booking.priceMode,
          priceCents: booking.priceCents,
          currency: booking.currency,
          placeKind: booking.placeKind,
          placeLabel: booking.placeLabel,
          visitorName: booking.visitorName,
          visitorEmail: booking.visitorEmail,
          visitorPhone: booking.visitorPhone,
          visitorAddress: booking.visitorAddress,
          visitorNote: booking.visitorNote,
          cancelReason: booking.cancelReason,
          createdAt: booking.createdAt,
          confirmedAt: booking.status === "confirmed" || booking.status === "completed" || booking.status === "no_show" ? booking.createdAt : null,
          cancelledAt: booking.status.startsWith("cancelled") ? (booking.events.find((event) => event.action === "cancelled")?.at ?? null) : null,
          visitorLocale: booking.visitorLocale,
          visitorTimeZone: booking.visitorTimeZone,
          events: structuredClone(booking.events),
          // No e-mail leaves the demo, so none was tried or refused.
          mails: booking.mails.map((mail) => ({ ...mail, attempts: 0, lastError: null, permanent: false, nth: 0, finishedAt: null })),
        }));
    },

    // As my_booking_withdrawals: open ones first, sure ones before the others, then the newest.
    async withdrawals() {
      return structuredClone(load().withdrawals).sort((a, b) => Number(a.doneAt !== null) - Number(b.doneAt !== null) || Number(b.sure) - Number(a.sure) || b.receivedAt.localeCompare(a.receivedAt) || a.id.localeCompare(b.id));
    },

    async withdrawalDone(withdrawal, done) {
      change((data) => {
        const entry = data.withdrawals.find((item) => item.id === withdrawal);
        if (!entry) throw new BookingsError("notFound");
        entry.doneAt = done ? (entry.doneAt ?? iso(clock())) : null;
      });
    },

    async agreements() {
      return structuredClone(load().agreements).sort((a, b) => b.agreedAt.localeCompare(a.agreedAt) || a.id.localeCompare(b.id));
    },

    // The acceptance has the name and the address the notice has, as the database completes it (`booking_dpa_name`).
    async kept() {
      const data = load();
      const notice = site()?.notice;
      return {
        settings: true,
        healthAnsweredAt: data.healthAnsweredAt ?? null,
        acceptances: data.dpaAccepted === null ? [] : [{ version: data.dpaAccepted, acceptedAt: data.dpaAcceptedAt ?? null, name: textOrNull(notice?.name), address: textOrNull(notice?.address) }],
      };
    },

    // As my_booking_stats: by the local day of `createdAt`, visitors' bookings only, held times that lapsed left out.
    async stats(from, to) {
      if (to < from || to > addDays(from, 365)) throw new BookingsError("invalid");
      const data = change((stored) => {
        tick(stored);
        return stored;
      });
      const days = new Map<Day, BookingDayStats>();
      for (const booking of data.bookings) {
        const day = dayIn(data.settings.timeZone, new Date(booking.createdAt));
        if (day < from || day > to) continue;
        const counts = days.get(day) ?? { day, booked: 0, confirmed: 0, cancelled: 0, declined: 0 };
        days.set(day, counts);
        if (booking.source !== "visitor") continue;
        const confirmed = everConfirmed(booking);
        if (confirmed || booking.status !== "expired") counts.booked += 1;
        if (confirmed) counts.confirmed += 1;
        if (booking.status === "cancelled_visitor" || booking.status === "cancelled_owner") counts.cancelled += 1;
        if (booking.status === "declined") counts.declined += 1;
      }
      return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
    },

    async notifyEmailConfirm(code) {
      return change((data) => {
        if (data.notify.code === null || data.notify.expiresAt === null || Date.parse(data.notify.expiresAt) <= clock()) return { ok: false as const, reason: "expired" as const };
        if (code.trim() !== data.notify.code) return { ok: false as const, reason: "wrong" as const };
        data.notify = { ...data.notify, verified: true, code: null, expiresAt: null };
        bump(data);
        return { ok: true as const };
      });
    },

    async saveSettings(patch, revision) {
      return change((data) => {
        // As the constraint reminder_minutes_valid: at most two distinct lead times of 30 minutes to 7 days.
        if (patch.reminderMinutes !== undefined && !validReminders(patch.reminderMinutes)) throw new BookingsError("invalid", "reminder_minutes");
        const next = bump(data, revision);
        data.settings = { ...data.settings, ...patch, revision: next };
        return next;
      });
    },

    async savePlaces(places, revision) {
      return change((data) => {
        if (places.length > 6) throw new BookingsError("invalid", "places");
        const next = bump(data, revision);
        data.places = places.map((place) => ({ ...place, id: place.id ?? newId(), approval: place.id ? place.approval : place.kind === "visit" && place.approval === null ? "manual" : place.approval }));
        const known = new Set(data.places.map((place) => place.id));
        for (const service of data.services) service.options = service.options.filter((option) => known.has(option.placeId));
        return { revision: next, ids: data.places.map((place) => place.id) };
      });
    },

    async saveServices(services, revision) {
      return change((data) => {
        if (services.length > 20) throw new BookingsError("invalid", "services");
        if (services.some((service) => service.options.length < 1 || service.options.length > 8)) throw new BookingsError("invalid", "options");
        if (services.some((service) => service.options.some((option) => option.priceMode !== "fixed" && option.priceMode !== "free"))) throw new BookingsError("invalid", "price");
        const next = bump(data, revision);
        data.services = services.map((service) => ({ ...service, id: service.id ?? newId(), options: service.options.map((option) => ({ ...option, id: option.id ?? newId() })) }));
        return { revision: next, ids: data.services.map((service) => service.id) };
      });
    },

    async saveHours(week, revision) {
      return change((data) => {
        const next = bump(data, revision);
        data.calendar.hours = week.slice().sort((a, b) => a.weekday - b.weekday || a.start - b.start);
        return next;
      });
    },

    async saveOverride(day, ranges, revision) {
      return change((data) => {
        const next = bump(data, revision);
        data.calendar.overrides = [...data.calendar.overrides.filter((entry) => entry.day !== day), ...ranges.map((range) => ({ day, ...range }))];
        return next;
      });
    },

    async saveTimeOff(entry, label, revision) {
      return change((data) => {
        const next = bump(data, revision);
        const id = entry.id ?? newId();
        const row: TimeOff = "fromDay" in entry ? { id, label, fromDay: entry.fromDay, toDay: entry.toDay } : { id, label, from: entry.from, to: entry.to };
        data.calendar.timeOff = [...data.calendar.timeOff.filter((item) => item.id !== id), row];
        return { id, revision: next };
      });
    },

    async deleteTimeOff(id, revision) {
      return change((data) => {
        const next = bump(data, revision);
        data.calendar.timeOff = data.calendar.timeOff.filter((item) => item.id !== id);
        return next;
      });
    },

    async saveHolidayOverride(day, open, revision) {
      return change((data) => {
        const next = bump(data, revision);
        data.calendar.holidayOverrides = [...data.calendar.holidayOverrides.filter((entry) => entry.day !== day), ...(open === null ? [] : [{ day, open }])];
        return next;
      });
    },

    async acceptDpa(version) {
      change((data) => {
        // Accepted again, a version keeps its first time.
        if (data.dpaAccepted !== version) data.dpaAcceptedAt = iso(clock());
        data.dpaAccepted = version;
        bump(data);
      });
    },

    async answerHealth(answer) {
      change((data) => {
        data.settings.healthAnswer = answer;
        data.healthAnsweredAt = iso(clock());
        bump(data);
      });
    },

    async rotateFeed() {
      return change((data) => {
        data.settings.feed = true;
        data.settings.feedSince = iso(clock());
        bump(data);
        return newToken();
      });
    },

    async stopFeed() {
      change((data) => {
        data.settings.feed = false;
        data.settings.feedSince = null;
        bump(data);
      });
    },

    async calendars() {
      return change((data) => {
        const now = clock();
        runCalendarJob(data, now);
        return data.calendars.map(({ mark: _mark, ...calendar }) => ({ ...calendar, stale: isStale(calendar, now) }));
      });
    },

    // As booking_calendar_add: the contract and the health answer, the address, the label, then the same address, three calendars, ten adds a day.
    async addCalendar(url, typedLabel) {
      return change((data) => {
        const now = clock();
        needAgreement(data);
        const read = readCalendarAddress(url);
        if (!read) throw new BookingsError("invalid", "url");
        const label = (typedLabel ?? "").replace(/[\s\p{Cc}]+/gu, " ").trim() || calendarLabel(read.host);
        if (label.length > MAX_LABEL) throw new BookingsError("invalid", "label");
        const mark = markOf(read.address);
        if (data.calendars.some((calendar) => calendar.mark === mark)) throw new BookingsError("conflict", "duplicate");
        if (data.calendars.length >= MAX_CALENDARS) throw new BookingsError("limit", "calendars");
        const recent = data.calendarAdds.filter((added) => Date.parse(added) > now - 24 * HOUR);
        if (recent.length >= ADDS_A_DAY) throw new BookingsError("limit", "calendar_adds");
        const id = newId();
        data.calendars.push({ id, label, host: read.host, mark, state: "new", lastReadAt: null, lastOkAt: null, lastError: null, events: null, createdAt: iso(now) });
        data.calendarAdds = [...recent, iso(now)];
        bump(data);
        return { id, label, host: read.host };
      });
    },

    async removeCalendar(id) {
      change((data) => {
        if (!data.calendars.some((calendar) => calendar.id === id)) throw new BookingsError("notFound");
        data.calendars = data.calendars.filter((calendar) => calendar.id !== id);
        bump(data);
      });
    },

    async readCalendar(id) {
      return change((data) => {
        const now = clock();
        const calendar = data.calendars.find((entry) => entry.id === id);
        if (!calendar) throw new BookingsError("notFound");
        if (calendar.lastReadAt !== null && now - Date.parse(calendar.lastReadAt) < READ_BREAK) return "tooSoon";
        readDemoCalendar(calendar, now);
        return "read";
      });
    },

    async busy(from, to) {
      return change((data) => {
        runCalendarJob(data, clock());
        return demoBusy(data, Date.parse(from), Date.parse(to));
      });
    },
  };
  /* eslint-enable @typescript-eslint/require-await */
  return client;
}
