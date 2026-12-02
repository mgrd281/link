import { analyticsEnabled, manualPublishingEnabled } from "@/lib/flags";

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
}

/**
 * The options of this build, read from its switches. Every page that shows a legal text and every
 * contract e-mail that carries one passes these, so the AGB a customer receives are the AGB on the site
 * (§ 312f BGB). Server only: some switches are server variables.
 */
export function legalOptions(): Required<LegalOptions> {
  return { statistics: analyticsEnabled(), publishing: manualPublishingEnabled };
}
