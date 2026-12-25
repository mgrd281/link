import "server-only";

import { handOver } from "@/features/admin/mail";
import { bookingsCancelled, type BookingsCancelledData } from "@/features/email/templates/bookings-cancelled";
import type { EmailLocale } from "@/features/email/templates/render";
import { COMPANY } from "@/features/legal/company";
import { loadTranslator } from "@/features/moderation/server/submit";
import { BOOKINGS_TARGET } from "@/features/moderation/types";
import { pageAddress } from "@/lib/page-url";
import { siteUrl } from "@/lib/site-url";
import { serviceSupabase, type Db } from "@/lib/supabase/server";

/*
 * The e-mail to a creator whose future bookings the team cancelled (ADR 0110 §15): what was cancelled, and why. The
 * database names no reason for the cancellation itself. It rests on the decision that stopped the account, the page or
 * the bookings, so that decision's date, reason and ground go into the e-mail.
 */

export interface CreatorMailDeps {
  /** The server's own client: the member who cancels may not read a decision or an address. */
  db: () => Db;
  /** Sends what `message` builds and answers whether a delivering transport took it, null when nobody can say; never a throw (features/admin/mail.ts). */
  handOver: typeof handOver;
  now: () => Date;
}

const fromEnvironment: CreatorMailDeps = { db: () => serviceSupabase(), handOver, now: () => new Date() };

/** The restrictions that stop an account's bookings (`booking_stopped`), as PostgREST filters them. */
const STOPS = `action.in.(suspend,unpublish),and(action.eq.hide_block,block_id.eq."${BOOKINGS_TARGET}")`;

type Found = Pick<BookingsCancelledData, "to" | "locale" | "page" | "decidedAt" | "ground" | "reason">;

/** What went wrong, for the log: which read and the database's code, never its message (it may hold an address). */
const failed = (what: string, { code = "" }: { code?: string | undefined }) => new Error(`${what}: ${code === "" ? "unknown" : code}`);

/** The account's address, its page and the newest decision in force that stopped its bookings; null when one is missing. */
async function read(db: Db, customer: string): Promise<Found | null> {
  const [profile, decision, user] = await Promise.all([
    db.from("profiles").select("username, locale").eq("id", customer).maybeSingle(),
    db.from("moderation_decisions").select("decided_at, ground, reason").eq("profile_id", customer).is("lifted_at", null).or(STOPS).order("decided_at", { ascending: false }).limit(1).maybeSingle(),
    db.auth.admin.getUserById(customer),
  ]);
  if (profile.error) throw failed("profile", profile.error);
  if (decision.error) throw failed("decision", decision.error);
  if (user.error) throw failed("address", user.error);
  const to = user.data.user.email;
  const ground = decision.data?.ground;
  if (!to || !profile.data || !decision.data || (ground !== "illegal" && ground !== "terms")) return null;
  const { username, locale } = profile.data;
  const spoken: EmailLocale = locale === "en" || locale === "ar" ? locale : "de";
  return { to, locale: spoken, page: pageAddress(username), decidedAt: new Date(decision.data.decided_at), ground, reason: decision.data.reason };
}

/**
 * Tells the creator that the team cancelled `cancelled` of their future bookings. Answers whether the e-mail went out:
 * false without an address or a decision and when the transport refused it, null when it may have gone out all the same (no
 * answer in time). The log names every failure without a name or an address. The bookings are cancelled whatever this answers.
 */
export function mailCancelledCreator(customer: string, cancelled: number, deps: CreatorMailDeps = fromEnvironment): Promise<boolean | null> {
  return deps.handOver(async () => {
    const found = await read(deps.db(), customer);
    if (found === null) return null;
    return bookingsCancelled({ ...found, count: cancelled, cancelledAt: deps.now(), site: siteUrl().origin, contact: COMPANY.email }, await loadTranslator(found.locale));
  }, "bookings_cancelled_mail_failed");
}
