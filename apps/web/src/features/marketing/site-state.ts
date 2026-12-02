import { analyticsEnabled, manualPublishingEnabled, paymentsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import type { SiteState } from "./pricing";

/**
 * The switches the website's words depend on, as this build runs: whether Pro and the page service
 * can be bought (payments), whether creator pages are counted (the demo's sample numbers, or real
 * accounts with the cookie-free counter on), and whether manual publishing ships (the demo always;
 * real accounts with its build flag, set once its migration is on the database). Server only: the
 * counter's switch is a server variable. Static pages read it while they are built (it is a build
 * variable in turbo.json).
 */
export function siteState(): SiteState {
  return { payments: paymentsEnabled, statistics: !supabaseEnabled || analyticsEnabled(), publishing: manualPublishingEnabled };
}
