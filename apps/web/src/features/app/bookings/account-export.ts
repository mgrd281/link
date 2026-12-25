import { loadBookingsClient } from "./client";
import { BookingsError, type Agreement, type BookingsClient, type BookingSettings, type BookingsKept, type BookingsState, type BusySpan, type CalendarConnection, type CalendarData, type DpaAcceptance, type ExportRow, type Offer, type OwnerLocale, type Withdrawal } from "./types";

/*
 * Buchungen in "Meine Daten exportieren" (ADR 0110 §17, Export): what Linkyo keeps about the account there, in one shape
 * for the demo and for real accounts, because both go through the place's client. Loaded by the account's store when
 * somebody exports, and only while bookings are on.
 */

export interface AccountBookings {
  /** Null: the account has stored none. The feed's address is not kept anywhere, only that there is one and since when. */
  settings: (Omit<BookingSettings, "revision"> & { healthAnsweredAt: string | null; notifyEmail: { address: string | null; verified: boolean } }) | null;
  acceptances: DpaAcceptance[];
  places: Offer["places"];
  services: Offer["services"];
  hours: CalendarData["hours"];
  /** Other hours on single days, days and times off, and the creator's own choice for a holiday. */
  otherHours: CalendarData["overrides"];
  timeOff: CalendarData["timeOff"];
  holidays: CalendarData["holidayOverrides"];
  /** That a calendar is connected, by its name and dates: its address is a secret (ADR 0110 §13). */
  calendars: Pick<CalendarConnection, "label" | "createdAt" | "lastReadAt" | "lastOkAt">[];
  /** The times read from them. */
  busyTimes: BusySpan[];
  /** Every booking, read in one answer as the CSV reads it. */
  bookings: ExportRow[];
  /** What visitors agreed to with paid bookings, and the declarations of withdrawal (ADR 0143), as the database answers them. */
  bookingAgreements: Agreement[];
  bookingWithdrawals: Withdrawal[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** `my_booking_busy` answers 31 days at most. The purge leaves nothing that ended over 3 days ago; calendars are read 374 days ahead at most. */
const BUSY_DAYS = { step: 31, back: 4, ahead: 375 } as const;
/** The database's API answers at most this many rows at once (`max_rows` in supabase/config.toml). */
const FULL = 1000;

/**
 * Nothing, where the database has no such table or function yet, or refuses its functions to an account that was suspended
 * while its dashboard was open (it still gets the rest of its file). Any other failure ends the export.
 */
const orNone = <T>(read: Promise<T>, none: T): Promise<T> =>
  read.catch((error: unknown) => {
    if (error instanceof BookingsError && (error.code === "unavailable" || error.code === "forbidden")) return none;
    throw error;
  });

/** The busy times that touch the range, once each: a full answer may have been cut off, so its range is read in halves. */
async function busyBetween(client: BookingsClient, from: number, to: number, into: Map<string, BusySpan>): Promise<void> {
  const spans = await orNone(client.busy(new Date(from).toISOString(), new Date(to).toISOString()), []);
  if (spans.length >= FULL && to - from > HOUR) {
    const middle = Math.round((from + to) / 2);
    await busyBetween(client, from, middle, into);
    await busyBetween(client, middle, to, into);
    return;
  }
  for (const span of spans) into.set(`${span.start} ${span.end}`, span);
}

function settingsOf(state: BookingsState, kept: BookingsKept): AccountBookings["settings"] {
  const { revision: _revision, ...settings } = state.settings;
  const { address, verified } = state.notifyEmail;
  return { ...settings, healthAnsweredAt: kept.healthAnsweredAt, notifyEmail: { address, verified } };
}

export async function accountBookings(lang: OwnerLocale): Promise<AccountBookings> {
  const client = await loadBookingsClient(lang);
  const [state, kept, offer, calendar, connected, bookings, bookingAgreements, bookingWithdrawals] = await Promise.all([
    orNone(client.state(), null),
    orNone(client.kept(), null),
    orNone(client.offer(), { places: [], services: [] }),
    orNone(client.calendar(), { hours: [], overrides: [], timeOff: [], holidayOverrides: [] }),
    orNone(client.calendars(), []),
    orNone(client.exportRows(), []),
    orNone(client.agreements(), []),
    orNone(client.withdrawals(), []),
  ]);
  const busy = new Map<string, BusySpan>();
  if (connected.length > 0) {
    const now = Date.now();
    for (let day = -BUSY_DAYS.back; day < BUSY_DAYS.ahead; day += BUSY_DAYS.step) await busyBetween(client, now + day * DAY, now + (day + BUSY_DAYS.step) * DAY, busy);
  }
  return {
    settings: state && kept?.settings ? settingsOf(state, kept) : null,
    acceptances: kept?.acceptances ?? [],
    places: offer.places,
    services: offer.services,
    hours: calendar.hours,
    otherHours: calendar.overrides,
    timeOff: calendar.timeOff,
    holidays: calendar.holidayOverrides,
    calendars: connected.map(({ label, createdAt, lastReadAt, lastOkAt }) => ({ label, createdAt, lastReadAt, lastOkAt })),
    busyTimes: [...busy.values()],
    bookings,
    bookingAgreements,
    bookingWithdrawals,
  };
}
