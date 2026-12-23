import { withTeam } from "../live";
import { onSignOut } from "./contact-clock";
import type { BookingRecord, Found } from "./types";

/*
 * The last answer of "Nachschlagen", so that "back" from a booking shows the list again without a second code. It lives
 * in this module only: until the next search, ten minutes, a sign-out or a reload. The typed address is never part of it.
 */

const KEEP_MS = 10 * 60_000;

/** An account by its id, or the masked bookings one address has. */
export type Lookup = { way: "page"; customer: string } | { way: "email"; found: Found };

let last: { lookup: Lookup; until: number } | null = null;
let listening = false;

export const lastLookup = withTeam({
  get: (): Lookup | null => (last !== null && Date.now() < last.until ? last.lookup : null),
  /** Null: a new search began. */
  set(lookup: Lookup | null): void {
    if (!listening) {
      listening = true;
      onSignOut(lastLookup.forget);
    }
    last = lookup && { lookup, until: Date.now() + KEEP_MS };
  },
  /** A booking as it was just read: the list says the same when the member comes back to it. */
  seen({ reference, status, service, startsAt }: Pick<BookingRecord, "reference" | "status" | "service" | "startsAt">): void {
    if (last?.lookup.way !== "email") return;
    const { found } = last.lookup;
    const bookings = found.bookings.map((booking) => (booking.reference === reference ? { ...booking, status, service, startsAt } : booking));
    last = { ...last, lookup: { way: "email", found: { ...found, bookings } } };
  },
  forget: (): void => {
    last = null;
  },
  refresh: () => Promise.resolve(),
});
