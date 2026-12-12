import { domainsEnabled } from "@/features/custom-domains/server/config";
import { eventFeedsEnabled } from "@/features/event-feeds/server/config";
import { fanListEnabled } from "@/features/fans/server/config";
import { mcpAvailable } from "@/features/mcp/config";
import { musicStoresAsked } from "@/features/music-links/server/config";
import type { MusicStore } from "@/features/music-links/types";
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
  /**
   * Tour dates from Ticketmaster run (ADR 0104: TICKETMASTER_API_KEY with real accounts, `eventFeedsEnabled()`): the
   * Datenschutz describes what our server asks Ticketmaster and what it keeps (#ticketmaster). The AGB's § 3 paragraph
   * on dates from connected services does not follow it: contract terms stay the same the day the key is set.
   */
  tourDates?: boolean;
  /**
   * The fan list runs (ADR 0122: `LINKYO_FANS=on` with real accounts and a working mail transport, `fanListEnabled()`):
   * the Datenschutz describes the sign-up form on creator pages, the double opt-in mail and what is kept (#fan-list). The
   * AGB's annex on processing for the fan list (#avv) does not follow it: contract terms stay the same the day it is on.
   */
  fans?: boolean;
  /**
   * The smart music link (ADR 0123): the services our server asks while a creator looks up a release
   * (`musicStoresAsked()`: Deezer and Apple without a key, Spotify, YouTube and TIDAL once their keys are set). Empty
   * while MUSIC_LOOKUP=off or without real accounts: then the Datenschutz says nothing about it (#musik-links).
   */
  musicStores?: readonly MusicStore[];
  /**
   * Creators can connect their own domain (ADR 0125: VERCEL_API_TOKEN and VERCEL_PROJECT_ID with real accounts,
   * `domainsEnabled()`): the Datenschutz describes what is stored, the DNS checks and what Vercel receives
   * (#eigene-domain). The AGB's § 4 item on an own domain does not follow it: contract terms stay the same the day the
   * token is set.
   */
  domains?: boolean;
  /**
   * Creators can connect AI assistants over MCP (ADR 0126: LINKYO_MCP=on with real accounts, `mcpAvailable()`): the
   * Datenschutz says what an assistant receives, what we keep about a connection and for how long (#ki-assistenten).
   */
  assistants?: boolean;
}

/**
 * The options of this build, read from its switches. Every page that shows a legal text and every
 * contract e-mail that carries one passes these, so the AGB a customer receives are the AGB on the site
 * (§ 312f BGB). Server only: some switches are server variables.
 */
export function legalOptions(): Required<LegalOptions> {
  return {
    statistics: analyticsEnabled(),
    publishing: manualPublishingEnabled,
    tourDates: eventFeedsEnabled(),
    fans: fanListEnabled(),
    musicStores: musicStoresAsked(),
    domains: domainsEnabled(),
    assistants: mcpAvailable(),
  };
}
