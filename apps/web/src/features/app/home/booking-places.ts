import type { Block, CreatorKind } from "@linkyo/blocks";

/*
 * What Buchungen had on Home at the last visit on this device (H1). The booking step, the notice of a request that lapses
 * and the card "Nächste Buchungen" come with an answer that is there after the page; Home holds their places from the
 * first drawing, so nothing moves when it comes. Kept per account and only as a shape: which step, two heights, and until
 * when that notice counts. No name, no booking, nothing a visitor wrote. Kept only where Home had something else than one
 * would expect of the account (`expectedPlaces`), "nothing" too: a page can carry its times and never have been set up.
 * So an account without bookings keeps nothing.
 */

/** What Home's booking step leads to: the setup, the outside link after a health "Ja", or what still keeps visitors from booking. */
export type BookingStep = "setup" | "health" | "waiting";

export interface BookingPlaces {
  step: BookingStep | null;
  /** The step is behind them: it stands with the finished ones. */
  done: boolean;
  /** Heights in pixels, 0 for none: the notice above the next step, the card under it. */
  notice: number;
  card: number;
  /** When the request of that notice lapses (milliseconds): from then on nobody expects it. */
  until: number;
}

const STEPS: readonly unknown[] = ["setup", "health", "waiting"] satisfies BookingStep[];
/** Neither a height nor a time: a place never takes more than a screen from what this browser's storage says. */
const TALLEST = 600;
export const NOTHING: BookingPlaces = { step: null, done: false, notice: 0, card: 0, until: 0 };

/** The storage key, per account. */
export const placesKey = (accountId: string) => `linkyo.app.homeBookings.${accountId}`;

const height = (value: unknown) => (typeof value === "number" && value > 0 && value <= TALLEST ? value : 0);

/** The places of the last visit; null without one, and for anything that is no such note. */
export function recalledPlaces(accountId: string, now: number): BookingPlaces | null {
  try {
    const note = JSON.parse(window.localStorage.getItem(placesKey(accountId)) ?? "null") as Partial<Record<keyof BookingPlaces, unknown>> | null;
    if (note === null || typeof note !== "object") return null;
    const until = typeof note.until === "number" ? note.until : 0;
    return {
      step: STEPS.includes(note.step) ? (note.step as BookingStep) : null,
      done: note.done === true,
      notice: until > now ? height(note.notice) : 0,
      card: height(note.card),
      until,
    };
  } catch {
    return null;
  }
}

/**
 * Keeps the shape for the next visit, or forgets the last one when it is what one would expect anyway (`expected`).
 * Storage that cannot keep it: the next visit starts from that expectation.
 */
export function rememberPlaces(accountId: string, places: BookingPlaces, expected: BookingPlaces): void {
  try {
    if ((["step", "done", "notice", "card"] as const).every((part) => places[part] === expected[part])) window.localStorage.removeItem(placesKey(accountId));
    else window.localStorage.setItem(placesKey(accountId), JSON.stringify(places));
  } catch {
    // Nothing to keep it in.
  }
}

/**
 * The kinds that are offered bookings through Linkyo from the start: the welcome flow asks them how people book (plan B6
 * item 7), and Home has the setup as a step. A lawyer is not among them (ADR 0142): the welcome flow asks for the link of
 * the practice's own tool instead.
 */
const BOOKING_KINDS: ReadonlySet<CreatorKind> = new Set(["business", "marketing", "coach", "shop"]);
export const bookingsOffered = (kind: CreatorKind | null | undefined): boolean => Boolean(kind && BOOKING_KINDS.has(kind));

/**
 * What to expect on a device that has no note. A page with its times on it has bookings: the step is done, and a
 * request may lapse, so that notice's place is held too (1 px: as high as the place itself is). A kind that books is
 * offered the setup. Any other account has no bookings, and nothing is held for it.
 */
export function expectedPlaces(kind: CreatorKind | undefined, blocks: readonly Block[]): BookingPlaces {
  if (blocks.some((block) => block.type === "booking")) return { ...NOTHING, step: "waiting", done: true, notice: 1 };
  return bookingsOffered(kind) ? { ...NOTHING, step: "setup" } : NOTHING;
}
