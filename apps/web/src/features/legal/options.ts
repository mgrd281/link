import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { analyticsEnabled, errorReportsEnabled, manualPublishingEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * What the legal texts describe, one field per switch of the running build: a section, an AGB item or
 * an annex part shows only while its feature is on, so the texts never say more or less than what
 * happens. A missing field is off. Each feature adds its own field here and in `legalOptions()`.
 */
export interface LegalOptions {
  /** The cookie-free counting of creator-page visits runs (`LINKYO_ANALYTICS`): the Datenschutz describes it (#statistik). */
  statistics?: boolean;
  /**
   * "Manuell veröffentlichen" ships (ADR 0098, NEXT_PUBLIC_MANUAL_PUBLISHING with real accounts): the Datenschutz names
   * the published copy and how long it is kept, and the AGB's "Übernahme" says when visitors see an applied proposal.
   */
  publishing?: boolean;
  /**
   * Tour dates from Ticketmaster run (ADR 0104: TICKETMASTER_API_KEY with real accounts, `eventFeedsEnabled()`): the
   * Datenschutz describes what our server asks Ticketmaster and what it keeps (#ticketmaster). The AGB's § 3 paragraph
   * on dates from connected services does not follow it: contract terms stay the same the day the key is set.
   */
  tourDates?: boolean;
  /**
   * The dashboard and the team area report their failures (ADR 0128, NEXT_PUBLIC_ERROR_REPORTS with real accounts): the
   * Datenschutz says what a report holds and how long it is kept (#fehlerberichte).
   */
  errorReports?: boolean;
}

/**
 * The options of this build, read from its switches. Every page that shows a legal text and every
 * contract e-mail that carries one passes these, so the AGB a customer receives are the AGB on the site
 * (§ 312f BGB). Server only: some switches are server variables.
 */
export function legalOptions(): Required<LegalOptions> {
  return { statistics: analyticsEnabled(), publishing: manualPublishingEnabled, tourDates: eventFeedsEnabled(), errorReports: errorReportsEnabled && supabaseEnabled };
}
