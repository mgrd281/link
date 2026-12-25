import { parseDb } from "@/features/account/local-store";

import { parseSite } from "../import";

import type { VersionSite } from "./versions";

/*
 * One stored version, checked as an imported file is. The check brings the page's schema and with it Zod, so the screen
 * loads this file when a version is opened and not with the list (ADR 0137).
 */

/** A stored snapshot (`{ page, theme, legal }`) as a restore takes it: checked like an imported file, or null. */
export function parseVersion(snapshot: unknown): VersionSite | null {
  const site = parseSite(snapshot);
  return site ? { page: site.page, theme: site.theme } : null;
}

/** One demo version's page and look, or null when it is gone or does not parse. */
export function demoVersion(raw: string | null, accountId: string, id: number): VersionSite | null {
  const found = parseDb(raw).versions?.[accountId]?.find((version) => version.id === id);
  return found ? parseVersion(found.snapshot) : null;
}
