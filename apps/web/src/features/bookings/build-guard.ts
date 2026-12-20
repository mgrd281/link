import { readBookings } from "../../lib/flags";

/**
 * The bookings build guard (ADR 0110 §16), in `BUILD_GUARDS` (next.config.ts). Relative imports only: next.config.ts
 * loads it before the app's path aliases exist.
 *
 * Today's skeleton refuses three things while bookings are on (`NEXT_PUBLIC_BOOKINGS=1`):
 *
 * - A production build (`VERCEL_ENV=production`, or a launch build, `LAUNCH=1`) without real accounts: production is a
 *   demo deployment today, and bookings must show nothing there before their backend is live ("Buchungen brauchen
 *   echte Konten"). Preview, CI and local builds may set the flag over the demo.
 * - Real accounts with no transport that sends mail: unset, empty or "console" send nothing, and a booking that
 *   confirms on screen but never e-mails its confirmation, manage link and invite is a promise the product cannot
 *   keep; a name that is no transport is refused too (it would fail at run time).
 * - "capture" in a production build or on Vercel at all: it writes files for local tests and throws on Vercel at send
 *   time (features/email/capture-sender.ts). "tem" passes everywhere, "capture" only off Vercel and outside production.
 *
 * Phase B3 completes it: the booking secrets (`BOOKING_TOKEN_SECRET`, `BOOKING_EMAIL_FROM`, …) and "tem" with
 * Scaleway's settings for a production build.
 */
export const SENDING_TRANSPORTS: readonly string[] = ["tem", "capture"];

export interface BookingsBuild {
  /** NEXT_PUBLIC_BOOKINGS. */
  bookings: string | undefined;
  /** Real accounts (`supabaseEnabled`). */
  accounts: boolean;
  /** EMAIL_TRANSPORT. */
  emailTransport: string | undefined;
  /** VERCEL: set on every Vercel build, production and previews alike. */
  vercel: string | undefined;
  /** VERCEL_ENV: "production" for the production deployment. */
  vercelEnv: string | undefined;
  /** LAUNCH: "1" for the launch build. */
  launch: string | undefined;
}

export function assertBookingsReady({ bookings, accounts, emailTransport, vercel, vercelEnv, launch }: BookingsBuild): void {
  if (!readBookings(bookings)) return;
  const production = vercelEnv?.trim() === "production" || launch?.trim() === "1";
  if (production && !accounts) {
    throw new Error(
      "NEXT_PUBLIC_BOOKINGS=1 in a production build needs real accounts (Buchungen brauchen echte Konten): production is a demo deployment and must show nothing of bookings before their backend is live",
    );
  }
  if (!accounts) return;
  const transport = emailTransport?.trim() ?? "";
  const hosted = production || (vercel?.trim() ?? "") !== "";
  if (!SENDING_TRANSPORTS.includes(transport) || (transport === "capture" && hosted)) {
    throw new Error(
      `NEXT_PUBLIC_BOOKINGS=1 with real accounts needs EMAIL_TRANSPORT=tem (or capture in local tests), not ${transport === "" ? "unset" : `"${transport}"`}${transport === "capture" ? " on Vercel or in production" : ""}: booking e-mails must really go out`,
    );
  }
}
