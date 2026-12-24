import { supabaseEnabled } from "./supabase/config";

/**
 * Public switches, fixed at build time (NEXT_PUBLIC_*: inlined into the bundle, never secret).
 * Everything that depends on accounts or payments stays off on the live demo deployment.
 */

export type PaymentsMode = "off" | "test" | "live";

/** NEXT_PUBLIC_PAYMENTS as a mode: only "test" or "live", and only with real accounts. */
export function readPaymentsMode(value: string | undefined, accounts: boolean): PaymentsMode {
  return accounts && (value === "test" || value === "live") ? value : "off";
}

/** "test" shows the test-mode banner; "live" only builds with real company data (live-guard.ts). */
export const paymentsMode: PaymentsMode = readPaymentsMode(process.env.NEXT_PUBLIC_PAYMENTS, supabaseEnabled);
/** Service page, checkouts, withdrawal and cancellation forms, contract links and the Pro buy button. */
export const paymentsEnabled: boolean = paymentsMode !== "off";
/** Mounts the payment form when set (phase 2); without it the payment slot says it is not set up. */
export const stripePublishableKey: string = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
/** The homepage's AI tab (it also needs a real recording). */
export const aiTryPublic: boolean = process.env.NEXT_PUBLIC_AI_TRY === "1";

/**
 * Manual publishing (ADR 0098): always in the demo; with real accounts only once NEXT_PUBLIC_MANUAL_PUBLISHING is
 * exactly "1", which is set only after a read-only check that its migration is on the database.
 */
export function readManualPublishing(value: string | undefined, accounts: boolean): boolean {
  return !accounts || value === "1";
}

/** "Manuell veröffentlichen": the switch, the Publish controls, the published copy's reads and the publish route. */
export const manualPublishingEnabled: boolean = readManualPublishing(process.env.NEXT_PUBLIC_MANUAL_PUBLISHING, supabaseEnabled);

/**
 * Bookings (ADR 0110 §16): only for exactly "1", in demo and real mode alike, unlike manual publishing (always on in
 * the demo): production is a demo deployment today and must show nothing of bookings before their backend is live.
 * Local, CI and preview builds set it once booking screens exist; production gets it only through the owner's go-live
 * steps. The build guard (features/bookings/build-guard.ts) refuses a build that sets it without a way to send mail.
 */
export function readBookings(value: string | undefined): boolean {
  return value === "1";
}

/** The booking block, the visitor's steps, "Buchungen" in the dashboard and every line that mentions them. */
export const bookingsEnabled: boolean = readBookings(process.env.NEXT_PUBLIC_BOOKINGS);

/**
 * Bookings are live (`siteState().bookings`, ADR 0110 §16): real accounts, the flag and the bookings migration on the
 * database, all three. A demo build with the flag shows the example flows and the dashboard's demo, never a site line
 * that says bookings are there; nor does a real build whose database runs behind the code (the hosted state before the
 * owner's bookings step). `migrated` is the probe's answer (features/bookings/server/migration.ts).
 */
export function readBookingsLive(accounts: boolean, flag: boolean, migrated: boolean): boolean {
  return accounts && flag && migrated;
}

/**
 * Failure reports of the dashboard and the team area (ADR 0128): only for exactly "1". Off: no listener, no report,
 * POST /api/client-error does not exist (404) and the Datenschutz does not mention them. Production gets it through the
 * owner's step, after the migration is applied and the Datenschutz passage approved. With the flag and no real accounts
 * (the demo) the listeners stand, but nothing is sent.
 */
export function readErrorReports(value: string | undefined): boolean {
  return value === "1";
}

/** The listeners under /app and /admin, POST /api/client-error and, with real accounts, the Datenschutz section on them. */
export const errorReportsEnabled: boolean = readErrorReports(process.env.NEXT_PUBLIC_ERROR_REPORTS);

/**
 * Cookie-free page analytics (Stage 3): a server switch, read on each request. Only the exact value
 * "on" turns it on; production has had it on since 2026-11-25 (ADR 0081, "Update"). Unset means
 * creator pages render no beacon island, /api/collect answers 204 and stores nothing, and real-mode
 * Stats keep their "coming soon" state; removing the variable and redeploying switches it off. Never
 * NEXT_PUBLIC_: the browser learns of it only through the island being on the page.
 */
export function analyticsEnabled(): boolean {
  return process.env.LINKYO_ANALYTICS === "on";
}

/**
 * Loading times of real visits (H3.2): a server switch like `analyticsEnabled`. Only the exact value "on", and only with
 * real accounts, turns it on; production leaves it unset until the Datenschutz has the owner's passage on it. The pages
 * under a language are prerendered, so a change needs a new deployment. Off: no page carries the script and
 * /api/collect stores no loading time.
 */
export function webVitalsEnabled(): boolean {
  return process.env.LINKYO_WEB_VITALS === "on" && supabaseEnabled;
}
