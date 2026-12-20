import { readBookings } from "../../lib/flags";

/**
 * The bookings build guard (ADR 0110 §16), in `BUILD_GUARDS` (next.config.ts). Relative imports only: next.config.ts
 * loads it before the app's path aliases exist (and never `server-only` modules, which throw outside the server
 * bundle). It names the variables it misses, never their values.
 *
 * While bookings are on (`NEXT_PUBLIC_BOOKINGS=1`) it refuses:
 *
 * - A production build (`VERCEL_ENV=production`, or a launch build, `LAUNCH=1`) without real accounts: production is a
 *   demo deployment today, and bookings must show nothing there before their backend is live ("Buchungen brauchen
 *   echte Konten"). Preview, CI and local builds may set the flag over the demo.
 * - Real accounts with no transport that sends mail: unset, empty or "console" send nothing, and a booking that
 *   confirms on screen but never e-mails its confirmation, manage link and invite is a promise the product cannot
 *   keep; a name that is no transport is refused too (it would fail at run time). "capture" passes only off Vercel and
 *   outside production: it writes files for local tests and throws on Vercel at send time
 *   (features/email/capture-sender.ts).
 * - Real accounts without what the booking routes and the job need: the service-role key (`SUPABASE_SECRET_KEY`; the
 *   visitor routes run as the service role), `BOOKING_TOKEN_SECRET` of at least 32 bytes (the HKDF root of every token,
 *   code and key: `openssl rand -base64 48`), `MAINTENANCE_SECRET` (the job's bearer token), `AI_IP_SALT_SECRET` (the
 *   daily salt of the client address keys) and `BOOKING_EMAIL_FROM` (the sender and the invites' organizer, a bare
 *   address such as `termine@mail.linkyo.app`). During a rotation `BOOKING_TOKEN_SECRET_PREVIOUS` is checked as well:
 *   at least 32 bytes and not the current secret.
 * - A production build with "tem" but without Scaleway's `SCW_SECRET_KEY`, `SCW_PROJECT_ID` and `SCW_REGION`.
 */
export const SENDING_TRANSPORTS: readonly string[] = ["tem", "capture"];

/** The shortest `BOOKING_TOKEN_SECRET` (UTF-8 bytes), the same as `MIN_SECRET_BYTES` in server/tokens.ts. */
export const TOKEN_SECRET_MIN_BYTES = 32;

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
  /** SUPABASE_SECRET_KEY (or the older SUPABASE_SERVICE_ROLE_KEY, as lib/supabase/server.ts reads it). */
  serviceKey: string | undefined;
  /** BOOKING_TOKEN_SECRET. */
  tokenSecret: string | undefined;
  /** BOOKING_TOKEN_SECRET_PREVIOUS: the secret before a rotation, still checked for 30 days. */
  previousTokenSecret: string | undefined;
  /** MAINTENANCE_SECRET. */
  maintenanceSecret: string | undefined;
  /** AI_IP_SALT_SECRET. */
  ipSalt: string | undefined;
  /** BOOKING_EMAIL_FROM. */
  emailFrom: string | undefined;
  /** SCW_SECRET_KEY, SCW_PROJECT_ID and SCW_REGION: what "tem" needs to send. */
  scw: { secretKey: string | undefined; projectId: string | undefined; region: string | undefined };
}

const given = (value: string | undefined): boolean => (value?.trim() ?? "") !== "";
const bytes = (value: string): number => new TextEncoder().encode(value).length;
/** A bare address: what the ORGANIZER of an invite and the DKIM-signed From take (no display name, no brackets). */
const BARE_ADDRESS = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]+$/;

export function assertBookingsReady(build: BookingsBuild): void {
  const { bookings, accounts, emailTransport, vercel, vercelEnv, launch } = build;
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
  const missing = [
    ["SUPABASE_SECRET_KEY", build.serviceKey],
    ["BOOKING_TOKEN_SECRET", build.tokenSecret],
    ["MAINTENANCE_SECRET", build.maintenanceSecret],
    ["AI_IP_SALT_SECRET", build.ipSalt],
    ["BOOKING_EMAIL_FROM", build.emailFrom],
  ]
    .filter(([, value]) => !given(value))
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(`NEXT_PUBLIC_BOOKINGS=1 with real accounts needs ${missing.join(", ")} (ADR 0110 §16): the booking routes and their job cannot run without them`);
  }
  const secret = build.tokenSecret ?? "";
  if (bytes(secret) < TOKEN_SECRET_MIN_BYTES) {
    throw new Error(`BOOKING_TOKEN_SECRET must be at least ${String(TOKEN_SECRET_MIN_BYTES)} bytes (openssl rand -base64 48): every booking token, code and key derives from it`);
  }
  const previous = build.previousTokenSecret ?? "";
  if (given(previous) && bytes(previous) < TOKEN_SECRET_MIN_BYTES) {
    throw new Error(`BOOKING_TOKEN_SECRET_PREVIOUS must be at least ${String(TOKEN_SECRET_MIN_BYTES)} bytes: it is the secret before a rotation, checked for 30 days`);
  }
  if (given(previous) && previous === secret) {
    throw new Error("BOOKING_TOKEN_SECRET_PREVIOUS equals BOOKING_TOKEN_SECRET: a rotation moves the old value to _PREVIOUS and sets a new one");
  }
  if (!BARE_ADDRESS.test(build.emailFrom?.trim() ?? "")) {
    throw new Error("BOOKING_EMAIL_FROM must be a bare address (e.g. termine@mail.linkyo.app), without a name or brackets: it is the invites' organizer");
  }
  if (production && transport === "tem") {
    const scw = [
      ["SCW_SECRET_KEY", build.scw.secretKey],
      ["SCW_PROJECT_ID", build.scw.projectId],
      ["SCW_REGION", build.scw.region],
    ]
      .filter(([, value]) => !given(value))
      .map(([name]) => name);
    if (scw.length > 0) throw new Error(`NEXT_PUBLIC_BOOKINGS=1 in a production build with EMAIL_TRANSPORT=tem needs ${scw.join(", ")}: booking e-mails must really go out`);
  }
}
