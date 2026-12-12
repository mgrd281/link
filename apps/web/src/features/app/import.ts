import { pageSchema, type MediaKit, type Page } from "@linkyo/blocks";
import { storedKit } from "@linkyo/blocks/media-kit";
import { isDesktopStyle, isProjectsStyle, type CreatorThemeConfig } from "@linkyo/tokens/creator";

import type { Legal } from "@/features/account/types";

export interface ImportedSite {
  page: Page;
  theme: CreatorThemeConfig;
  legal: Legal | null;
}

const THEME_STRINGS = ["template", "preset", "accent", "neutral", "mode", "pairing", "buttonStyle", "buttonShape", "background"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads a Linkyo export (Settings → Export) or a bare `{ page, theme }` file. The page is checked
 * with the same schema the API uses; unknown theme keys are dropped. Returns null when the file
 * isn't a Linkyo page.
 */
export function parseImport(text: string): ImportedSite | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  return parseSite(isRecord(data) && isRecord(data.site) ? data.site : data);
}

/**
 * A stored `{ page, theme, legal }` (an export's `site`, a page version's snapshot, ADR 0120), checked as
 * `parseImport` checks a file: the page by the API's schema, only known theme keys. Null when it is not a page.
 */
export function parseSite(site: unknown): ImportedSite | null {
  if (!isRecord(site)) return null;
  const page = pageSchema.safeParse(site.page);
  if (!page.success) return null;

  const theme: Record<string, string | number> = {};
  if (isRecord(site.theme)) {
    for (const key of THEME_STRINGS) {
      const value = site.theme[key];
      if (typeof value === "string" && value.length <= 40) theme[key] = value;
    }
    if (typeof site.theme.tint === "number" && site.theme.tint >= 0 && site.theme.tint <= 1) theme.tint = site.theme.tint;
    // The owner's work layout is the one layout choice a theme stores. Only a known value is kept
    // (the list above checks length alone), so an export comes back as it went out.
    if (isProjectsStyle(site.theme.projects)) theme.projects = site.theme.projects;
    // The canvas desktop layout (ADR 0093) comes back as it went out.
    if (isDesktopStyle(site.theme.desktop)) theme.desktop = site.theme.desktop;
    // The second colour (ADR 0094) too, when it is a colour: the engine would drop anything else anyway.
    if (typeof site.theme.spot === "string" && /^#[0-9a-f]{6}$/i.test(site.theme.spot)) theme.spot = site.theme.spot;
  }

  const legal = isRecord(site.legal)
    ? {
        name: typeof site.legal.name === "string" ? site.legal.name : "",
        address: typeof site.legal.address === "string" ? site.legal.address : "",
        email: typeof site.legal.email === "string" ? site.legal.email : "",
        phone: typeof site.legal.phone === "string" ? site.legal.phone : "",
      }
    : null;

  return { page: page.data, theme, legal };
}

/**
 * The media kit an applied import leaves (ADR 0095): the file's kit content (the page's own kit when the file
 * has none), with the page's current switch. An import never publishes a kit, and never takes one down.
 */
export function importedKit(incoming: MediaKit | undefined, current: MediaKit | undefined): MediaKit | undefined {
  if (incoming === undefined) return current;
  const { on: _brought, ...content } = incoming;
  return storedKit(current?.on === true ? { ...content, on: true } : content);
}
