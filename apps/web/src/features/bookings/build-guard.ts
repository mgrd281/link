import { readBookings } from "../../lib/flags";

/**
 * The bookings build guard (ADR 0110 §16), in `BUILD_GUARDS` (next.config.ts). Relative imports only: next.config.ts
 * loads it before the app's path aliases exist.
 *
 * Today's skeleton refuses one thing: bookings on (`NEXT_PUBLIC_BOOKINGS=1`) with real accounts and no transport that
 * sends mail. Unset, empty or "console" send nothing, and a booking that confirms on screen but never e-mails its
 * confirmation, manage link and invite is a promise the product cannot keep; a name that is no transport is refused
 * too (it would fail at run time). "tem" and, outside production, "capture" pass. Phase B3 completes it: the booking
 * secrets (`BOOKING_TOKEN_SECRET`, `BOOKING_EMAIL_FROM`, …), "tem" with Scaleway's settings for a production build, and
 * no production build with the flag on over the demo deployment (no real accounts).
 */
export const SENDING_TRANSPORTS: readonly string[] = ["tem", "capture"];

export function assertBookingsReady({ bookings, accounts, emailTransport }: { bookings: string | undefined; accounts: boolean; emailTransport: string | undefined }): void {
  if (!readBookings(bookings) || !accounts) return;
  const transport = emailTransport?.trim() ?? "";
  if (!SENDING_TRANSPORTS.includes(transport)) {
    throw new Error(
      `NEXT_PUBLIC_BOOKINGS=1 with real accounts needs EMAIL_TRANSPORT=tem (or capture in tests), not ${transport === "" ? "unset" : `"${transport}"`}: booking e-mails must really go out`,
    );
  }
}
