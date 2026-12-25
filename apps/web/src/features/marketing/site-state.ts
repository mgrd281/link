import { bookingsLive } from "@/features/bookings/server/migration";
import { bookingRemindersLive } from "@/features/bookings/server/reminders";
import { domainsEnabled } from "@/features/custom-domains/server/config";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { fanListEnabled } from "@/features/fans/server/config";
import { mcpAvailable } from "@/features/mcp/config";
import { analyticsEnabled, manualPublishingEnabled, paymentsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import type { SiteState } from "./pricing";

/**
 * The switches the website's words depend on, as this build runs: whether Pro and the page service
 * can be bought (payments), whether creator pages are counted (the demo's sample numbers, or real
 * accounts with the cookie-free counter on), whether manual publishing ships (the demo always;
 * real accounts with its build flag, set once its migration is on the database), whether tour dates
 * from Ticketmaster run (real accounts with TICKETMASTER_API_KEY; the demo's sample artists never count,
 * so the live demo says "planned"), whether creator pages take sign-ups to a fan list (`fanListEnabled()`:
 * real accounts, LINKYO_FANS=on and e-mail that goes out; the demo's forms are samples, so it says "planned",
 * ADR 0122), whether creators can connect their own domain (`domainsEnabled()`: real accounts with
 * VERCEL_API_TOKEN and VERCEL_PROJECT_ID, ADR 0125; the demo's sample never counts), whether creators can connect
 * AI assistants (`mcpAvailable()`: real accounts with LINKYO_MCP=on, ADR 0126), and whether bookings are live (real
 * accounts, NEXT_PUBLIC_BOOKINGS and the bookings migration on the database, ADR 0110 §16: the switch that asks the
 * database, which is why this is async; `bookingReminders` adds LINKYO_BOOKING_REMINDERS=on and a fresh job heartbeat,
 * §12; with the flag off or in the demo nothing is asked). Server only: the counter's switch, the keys and the fan
 * list's and assistants' switches are server variables. Static pages read them while they are built (each is a build
 * variable in turbo.json, with EMAIL_TRANSPORT).
 */
export async function siteState(): Promise<SiteState> {
  return {
    payments: paymentsEnabled,
    statistics: !supabaseEnabled || analyticsEnabled(),
    publishing: manualPublishingEnabled,
    tourDates: supabaseEnabled && eventFeedsEnabled(),
    bookings: await bookingsLive(),
    bookingReminders: await bookingRemindersLive(),
    fans: fanListEnabled(),
    domains: domainsEnabled(),
    assistants: mcpAvailable(process.env, supabaseEnabled),
  };
}
