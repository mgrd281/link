import { addDays, dayIn, wallToInstant } from "@/lib/time/zoned";

import type { AccountBookings, BookingRecord, BookingsSummary, Contact, Found, MaskedPerson, TeamMail } from "./types";

/*
 * The demo of Buchungen in the team console: eleven bookings on three pages. Every person is made up; the addresses
 * (example.com) and the numbers (030 23125 000 to 999) reach nobody. Times go from the moment the demo is first asked;
 * what the team does here lives until the page is loaded again. Loaded only by a build without real accounts (read.ts,
 * actions.ts).
 */

const ZONE = "Europe/Berlin";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** `owner_resends_booking_day` of the database. */
const RESENDS_A_DAY = 3;
/** `calendar_stale_minutes` is 30: this one was not read for two days. */
const STALE_MINUTES = 2 * 24 * 60;

/** As `booking_mask_name()` and `booking_mask_email()` do. */
export const maskName = (name: string): string => `${Array.from(name.trim())[0] ?? ""}•••`;
export const maskEmail = (email: string): string => `${email.slice(0, 1)}•••@${(email.split("@")[1] ?? "").slice(0, 1)}•••`;
const mask = (person: Contact): MaskedPerson => ({ name: maskName(person.name), email: person.email === null ? null : maskEmail(person.email) });

interface SamplePage {
  id: string;
  username: string;
  services: AccountBookings["services"];
  calendars: ("ok" | "stale")[];
}
/** Customers of customers/sample.ts, so a page is found by its name; the third is the page of the fifth sample report. */
const PAGES = {
  moritz: {
    id: "cus_f0dc7448ec7816",
    username: "moritzlange164",
    services: [
      { title: "Coaching, eine Stunde", active: true },
      { title: "Kennenlerngespräch", active: true },
      { title: "Gruppentermin", active: false },
    ],
    calendars: ["ok"],
  },
  noah: {
    id: "cus_d3459fd06f6469",
    username: "noahkruger",
    services: [
      { title: "Beratung vor Ort", active: true },
      { title: "Beratung am Telefon", active: true },
    ],
    calendars: ["ok", "stale"],
  },
  lea: { id: "cus_e1c0de82372f2e", username: "leawagner", services: [{ title: "Massage", active: true }], calendars: [] },
} satisfies Record<string, SamplePage>;

interface SampleMail extends Omit<TeamMail, "resendable"> {
  sequence: number;
}
type SampleEvent = BookingRecord["events"][number];
interface SampleBooking extends Pick<BookingRecord, "reference" | "status" | "source" | "service" | "minutes" | "placeKind" | "placeLabel" | "startsAt" | "endsAt" | "createdAt"> {
  page: SamplePage;
  person: Contact | null;
  gone: BookingRecord["visitorGone"];
  sequence: number;
  events: SampleEvent[];
  mails: SampleMail[];
}

const JONAS: Contact = { name: "Jonas Weber", email: "jonas.weber@example.com", phone: "+49 30 23125 014" };
const iso = (time: number) => new Date(time).toISOString();

/** `booking_mail_fits()`: whether an e-mail of this kind still says what the booking is. */
const FITS: Partial<Record<string, readonly BookingRecord["status"][]>> = {
  confirmation: ["confirmed"],
  request_received: ["requested"],
  updated: ["requested", "confirmed"],
  cancelled: ["cancelled_visitor", "cancelled_owner"],
  declined: ["declined"],
};
const STANDS: readonly BookingRecord["status"][] = ["pending_code", "requested", "confirmed"];
/** What went to the person before, so that a cancellation reaches them too (`booking_mailed()`). */
const hears = (booking: SampleBooking) =>
  typeof booking.person?.email === "string" && booking.mails.some((mail) => mail.recipient === "visitor" && ["confirmation", "request_received", "code"].includes(mail.kind));

type Sent = "delivered" | "undeliverable" | "accepted";

function seed(now: number): SampleBooking[] {
  const today = dayIn(ZONE, new Date(now));
  let mails = 0;
  /** A wall clock in Berlin, `days` from today. */
  const at = (days: number, hour: number, minute = 0): number => {
    const [year = 0, month = 0, day = 0] = addDays(today, days).split("-").map(Number);
    const wall = wallToInstant(ZONE, year, month, day, hour, minute);
    return (wall.status === "overlap" ? wall.earlier : wall.instant).getTime();
  };
  const mail = (kind: string, written: number, more: Partial<SampleMail> = {}): SampleMail => ({
    id: `sample-mail-${String(++mails)}`,
    kind,
    recipient: kind.startsWith("owner_") ? "owner" : "visitor",
    state: "sent",
    delivery: "delivered",
    sequence: 0,
    createdAt: iso(written),
    dueAt: iso(written),
    sentAt: iso(written + 4000),
    ...more,
  });
  const waits = (kind: string, written: number, due: number, more: Partial<SampleMail> = {}) =>
    mail(kind, written, { state: "queued", delivery: null, dueAt: iso(due), sentAt: null, ...more });
  const event = (time: number, actor: SampleEvent["actor"], action: string, moved: [from: number, to: number] | null = null): SampleEvent => ({
    at: iso(time),
    actor,
    action,
    oldStartsAt: moved ? iso(moved[0]) : null,
    newStartsAt: moved ? iso(moved[1]) : null,
  });
  /** A booking somebody made on the page: typed the code two minutes later. */
  const booked = (written: number, first: "confirmation" | "request_received", delivery: Sent = "delivered") => ({
    source: "visitor" as const,
    createdAt: iso(written),
    events: [event(written, "visitor", "created"), event(written + 2 * MINUTE, "visitor", "code_confirmed")],
    mails: [
      mail("code", written),
      mail(first, written + 2 * MINUTE, { delivery }),
      mail(first === "confirmation" ? "owner_new" : "owner_request", written + 2 * MINUTE),
    ],
  });
  const when = (starts: number, minutes: number) => ({ startsAt: iso(starts), endsAt: iso(starts + minutes * MINUTE), minutes });
  const place = (placeKind: BookingRecord["placeKind"], placeLabel: string) => ({ placeKind, placeLabel });
  const base = { gone: null, sequence: 0 };
  const { moritz, noah, lea } = PAGES;

  const jonas = { made: at(-2, 18, 12), starts: at(3, 10) };
  const moved = { made: at(-9, 12, 40), changed: at(-1, 9, 5), from: at(5, 9), to: at(8, 9) };
  const cancelled = { made: at(-20, 20, 15), ended: at(-14, 8, 30), starts: at(-11, 14) };
  const done = { made: at(-109, 17, 20), starts: at(-95, 10) };
  const missed = { made: at(-12, 11, 5), starts: at(-6, 15) };

  const first = booked(jonas.made, "confirmation", "undeliverable");
  const second = booked(moved.made, "confirmation");
  const third = booked(cancelled.made, "confirmation");
  const fourth = booked(done.made, "confirmation");
  const fifth = booked(missed.made, "confirmation");

  /** The page of the report against its bookings: three people who will come. */
  const massage = (reference: string, days: number, hour: number, person: Contact): SampleBooking => ({
    ...base,
    ...booked(at(-4, 9 + days), "confirmation"),
    reference,
    page: lea,
    status: "confirmed",
    service: "Massage",
    ...when(at(days, hour), 60),
    ...place("studio", "Studio Ruhe"),
    person,
  });

  return [
    {
      ...base,
      ...first,
      mails: [...first.mails, waits("reminder", jonas.made + 2 * MINUTE, jonas.starts - DAY)],
      reference: "LY-4K7QX2",
      page: moritz,
      status: "confirmed",
      service: "Coaching, eine Stunde",
      ...when(jonas.starts, 60),
      ...place("studio", "Praxis am Stadtpark"),
      person: JONAS,
    },
    {
      ...base,
      ...booked(at(-1, 16, 48), "request_received"),
      reference: "LY-8M2RT5",
      page: moritz,
      status: "requested",
      service: "Kennenlerngespräch",
      ...when(at(5, 16, 30), 45),
      ...place("video", "Videoanruf"),
      person: { name: "Lea Sommer", email: "lea.sommer@example.com", phone: null },
    },
    {
      ...base,
      ...second,
      events: [...second.events, event(moved.changed, "visitor", "moved", [moved.from, moved.to])],
      mails: [
        ...second.mails,
        mail("reminder", moved.made, { state: "superseded", delivery: null, dueAt: iso(moved.from - DAY), sentAt: null }),
        mail("updated", moved.changed, { sequence: 1 }),
        mail("owner_changed", moved.changed, { sequence: 1 }),
        waits("reminder", moved.changed, moved.to - DAY, { sequence: 1 }),
      ],
      sequence: 1,
      reference: "LY-2V9HC7",
      page: moritz,
      status: "confirmed",
      service: "Coaching, eine Stunde",
      ...when(moved.to, 60),
      ...place("studio", "Praxis am Stadtpark"),
      person: { name: "Amira Haddad", email: "amira.haddad@example.com", phone: "+49 30 23125 208" },
    },
    {
      ...base,
      ...booked(now - 3 * HOUR, "confirmation", "accepted"),
      reference: "LY-6P3WN8",
      page: noah,
      status: "confirmed",
      service: "Beratung vor Ort",
      ...when(at(6, 14), 90),
      ...place("visit", "Bei dir in München"),
      person: JONAS,
    },
    {
      ...base,
      source: "owner",
      createdAt: iso(at(-3, 10, 20)),
      events: [event(at(-3, 10, 20), "owner", "created")],
      mails: [],
      reference: "LY-5D1JK4",
      page: noah,
      status: "confirmed",
      service: "Beratung am Telefon",
      ...when(at(2, 11), 30),
      ...place("phone", "Telefon"),
      person: { name: "Karl Brandt", email: null, phone: "+49 30 23125 377" },
    },
    {
      ...base,
      ...third,
      // Cancelled by a withdrawal, whose own e-mails hang on no booking (ADR 0143).
      events: [...third.events, event(cancelled.ended, "visitor", "cancelled", null), event(cancelled.ended, "visitor", "withdrawn")],
      mails: third.mails,
      sequence: 1,
      reference: "LY-7G0SB3",
      page: noah,
      status: "cancelled_visitor",
      service: "Beratung vor Ort",
      ...when(cancelled.starts, 90),
      ...place("visit", "Bei dir in München"),
      person: { name: "Nele Fuchs", email: "nele.fuchs@example.com", phone: null },
    },
    {
      ...base,
      ...fourth,
      events: [...fourth.events, event(done.starts + HOUR, "system", "completed")],
      mails: [...fourth.mails, mail("reminder", done.starts - DAY)],
      reference: "LY-9T6XE1",
      page: moritz,
      status: "completed",
      service: "Coaching, eine Stunde",
      ...when(done.starts, 60),
      ...place("studio", "Praxis am Stadtpark"),
      person: null,
      gone: "retention",
    },
    {
      ...base,
      ...fifth,
      events: [...fifth.events, event(missed.starts + 2 * HOUR, "owner", "no_show")],
      mails: [...fifth.mails, mail("reminder", missed.made, { state: "unknown", delivery: null, dueAt: iso(missed.starts - DAY), sentAt: null })],
      reference: "LY-3C8ZQ6",
      page: noah,
      status: "no_show",
      service: "Beratung am Telefon",
      ...when(missed.starts, 30),
      ...place("phone", "Telefon"),
      person: { name: "Tom Adler", email: "tom.adler@example.com", phone: "+49 30 23125 591" },
    },
    massage("LY-1A4FM6", 4, 13, { name: "Paula Stern", email: "paula.stern@example.com", phone: null }),
    massage("LY-1B5GN7", 9, 17, { name: "Emil Roth", email: "emil.roth@example.com", phone: "+49 30 23125 660" }),
    massage("LY-1C6HP8", 12, 11, { name: "Sofia Lindner", email: "sofia.lindner@example.com", phone: null }),
  ];
}

export function seedBookings(now: number) {
  const bookings = seed(now);
  let mails = 0;
  const find = (reference: string) => bookings.find((booking) => booking.reference === reference);
  const ahead = (booking: SampleBooking) => (booking.status === "requested" || booking.status === "confirmed") && Date.parse(booking.startsAt) > now;
  const creator = ({ id, username }: SamplePage) => ({ id, username, timeZone: ZONE });

  const teamMail = (booking: SampleBooking, { sequence, ...mail }: SampleMail): TeamMail => ({
    ...mail,
    resendable:
      mail.recipient === "visitor" &&
      mail.state !== "unknown" &&
      sequence === booking.sequence &&
      Date.parse(mail.kind === "cancelled" ? booking.endsAt : booking.startsAt) > now &&
      (booking.person?.email ?? null) !== null &&
      (FITS[mail.kind]?.includes(booking.status) ?? false),
  });
  const write = (booking: SampleBooking, kind: string, recipient: SampleMail["recipient"]) => {
    const written = iso(Date.now());
    booking.mails.push({ id: `sample-mail-new-${String(++mails)}`, kind, recipient, state: "queued", delivery: null, sequence: booking.sequence, createdAt: written, dueAt: written, sentAt: null });
  };
  /** Whether the person hears of it. */
  const cancel = (booking: SampleBooking, tellCreator: boolean): boolean => {
    const mailed = booking.status !== "pending_code" && hears(booking);
    booking.mails = booking.mails.map((mail) => (mail.state === "queued" ? { ...mail, state: "superseded" } : mail));
    booking.status = "cancelled_owner";
    booking.sequence += 1;
    booking.events.push({ at: iso(Date.now()), actor: "team", action: "cancelled", oldStartsAt: booking.startsAt, newStartsAt: null });
    if (mailed) write(booking, "cancelled", "visitor");
    if (tellCreator) write(booking, "owner_cancelled", "owner");
    return mailed;
  };

  return {
    references: (): string[] => bookings.map((booking) => booking.reference),

    booking(reference: string): BookingRecord | null {
      const booking = find(reference);
      if (!booking) return null;
      const { page, person, gone, sequence: _sequence, events, mails: rows, ...facts } = booking;
      return {
        ...facts,
        creator: creator(page),
        visitor: person === null ? null : mask(person),
        visitorGone: gone,
        visitorHears: hears(booking),
        events: events.map((event) => ({ ...event })),
        mails: rows.map((mail) => teamMail(booking, mail)),
        resendsLeft: Math.max(0, RESENDS_A_DAY - events.filter((event) => event.action === "resent").length),
        cancellable: STANDS.includes(booking.status),
      };
    },

    account(customer: string): AccountBookings {
      const page = Object.values<SamplePage>(PAGES).find((entry) => entry.id === customer);
      const own = bookings.filter((booking) => booking.page.id === customer);
      return {
        configured: page !== undefined,
        enabled: page !== undefined,
        hidden: false,
        stopped: false,
        timeZone: page ? ZONE : null,
        services: (page?.services ?? []).map((service) => ({ ...service })),
        calendars: (page?.calendars ?? []).map((state) => ({ state, lastOkAt: iso(Date.now() - (state === "ok" ? 9 : STALE_MINUTES) * MINUTE) })),
        upcoming: own.filter(ahead).length,
        requests: own.filter((booking) => ahead(booking) && booking.status === "requested").length,
        created30: own.filter((booking) => booking.source === "visitor" && Date.parse(booking.createdAt) >= now - 30 * DAY).length,
      };
    },

    /** The figures are fixed; the e-mails are those of the bookings one can open. */
    summary(): BookingsSummary {
      const at = Date.now();
      const beat = (job: string, minutes: number) => ({ job, lastRunAt: iso(at - minutes * MINUTE), lastOkAt: iso(at - minutes * MINUTE) });
      const sent = bookings.flatMap((booking) => booking.mails.map((mail) => ({ ...mail, reference: booking.reference })));
      const states = Object.values<SamplePage>(PAGES).flatMap((page) => page.calendars);
      // The receipt of a withdrawal that named no booking for sure (ADR 0143).
      const loose = { reference: null, kind: "withdrawal", recipient: "visitor", state: "sent", delivery: "undeliverable", createdAt: iso(at - 3 * DAY), dueAt: null, sentAt: iso(at - 3 * DAY) } as const;
      const wrong = [...sent, loose].filter((mail) => mail.state === "failed" || mail.state === "unknown" || mail.delivery === "undeliverable");
      return {
        at: iso(at),
        days: 30,
        bookings: { created: 31, cancelled: 4, ended: 24, noShow: 2 },
        creatorsOn: Object.keys(PAGES).length,
        calendars: { connected: states.length, stale: states.filter((state) => state === "stale").length, broken: 0, brokenLately: 0 },
        mails: {
          failed: wrong.filter((mail) => mail.state === "failed").length,
          undeliverable: wrong.filter((mail) => mail.delivery === "undeliverable").length,
          unknown: wrong.filter((mail) => mail.state === "unknown").length,
          due: sent.filter((mail) => mail.state === "queued" && mail.dueAt !== null && Date.parse(mail.dueAt) <= at).length,
          retrying: 0,
        },
        problems: wrong
          .map(({ reference, kind, recipient, state, delivery, sentAt, dueAt, createdAt }) => ({ reference, kind, recipient, state, delivery, at: sentAt ?? dueAt ?? createdAt }))
          .sort((a, b) => b.at.localeCompare(a.at)),
        heartbeats: [beat("booking-calendars", 9), beat("bookings", 2), beat("bookings-parity", 400)],
      };
    },

    find(typed: string): Found {
      const address = typed.trim().toLowerCase();
      const hits = bookings.filter((booking) => booking.person?.email === address).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
      return {
        total: hits.length,
        bookings: hits.flatMap(({ reference, status, service, startsAt, page, person }) => (person ? [{ reference, status, service, startsAt, creator: creator(page), visitor: mask(person) }] : [])),
      };
    },

    contact(reference: string): Contact | null {
      const person = find(reference)?.person;
      return person ? { ...person } : null;
    },

    resend(reference: string, id: string): void {
      const booking = find(reference);
      if (!booking?.mails.some((mail) => mail.id === id)) return;
      const again = iso(Date.now());
      booking.mails = booking.mails.map((mail) => (mail.id === id ? { ...mail, state: "queued", delivery: null, dueAt: again, sentAt: null } : mail));
      booking.events.push({ at: again, actor: "team", action: "resent", oldStartsAt: null, newStartsAt: null });
    },

    /** Whether an e-mail to the person would go out; one that does not stand any more stays as it is. */
    cancel(reference: string): boolean {
      const booking = find(reference);
      return booking !== undefined && STANDS.includes(booking.status) && cancel(booking, true);
    },

    /** How many it cancelled. */
    cancelFuture(customer: string): number {
      const own = bookings.filter((booking) => booking.page.id === customer && ahead(booking));
      for (const booking of own) cancel(booking, false);
      return own.length;
    },
  };
}

let demo: ReturnType<typeof seedBookings> | null = null;
/** This page's demo, from the moment it is first asked. */
export const bookingsDemo = () => (demo ??= seedBookings(Date.now()));
