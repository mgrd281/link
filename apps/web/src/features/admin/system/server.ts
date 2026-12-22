import "server-only";

import { bookingTransport } from "@/features/bookings/server/mail-transport";
import { remindersSwitchOn } from "@/features/bookings/server/reminders";
import { getEmailSender, readEmailTransport } from "@/features/email/send";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { analyticsEnabled, bookingsEnabled, errorReportsEnabled, manualPublishingEnabled, paymentsMode } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import type { SystemSite } from "./state";

type Env = Record<string, string | undefined>;

/** What e-mail does here: "broken" when a transport is named that cannot work (an unknown name, a setting missing). */
function emailState(env: Env): SystemSite["email"] {
  try {
    const transport = readEmailTransport(env.EMAIL_TRANSPORT);
    getEmailSender(env); // throws where a setting is missing or live payments would not really send
    // On Vercel the capture sender refuses every e-mail when it is asked to send one (features/email/capture-sender.ts).
    if (transport === "capture" && env.VERCEL) return "broken";
    return transport === "tem" ? "sending" : transport === "capture" ? "test" : "off";
  } catch {
    return "broken";
  }
}

/** What only this server knows, as yes, no or a word. Never a value, a length or a name of a customer. */
export function systemSite(env: Env = process.env): SystemSite {
  return {
    serverKey: (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? "") !== "",
    email: emailState(env),
    bookingEmail: bookingTransport(env) !== null,
    payments: paymentsMode,
    statistics: analyticsEnabled(),
    bookings: bookingsEnabled,
    reminders: remindersSwitchOn(env),
    publishing: manualPublishingEnabled,
    tourDates: eventFeedsEnabled(env),
    errorReports: errorReportsEnabled && supabaseEnabled,
  };
}
