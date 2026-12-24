import "server-only";

import type { Page } from "@linkyo/blocks";
import { cache } from "react";

import { filterPublic, parsePage, parseTheme, withoutThirdParties } from "@/features/creator/public-page";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

import { withIdentity } from "../identity";
import { PREVIEWS, previewPage, type Preview } from "../registry";

/**
 * Where a page under /p/<slug> comes from (H3.4): a page of the code is read as before and never asks the database; any
 * other slug is the page the team has put online, or none. The answer holds no invite hash, only whether there is one.
 */
const SLUG = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const LOCALES = ["de", "en", "ar"] as const;

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Read once a request (the page, its metadata and its viewport all ask). */
const readOnline = cache(async (slug: string): Promise<unknown> => {
  const { data, error } = await serviceSupabase().rpc("prepared_page", { page_slug: slug }).abortSignal(AbortSignal.timeout(4000));
  if (!error) return data;
  if (missingInDatabase(error)) return null;
  // Thrown, not "not found": a cached page then keeps its last copy, and nothing false is cached.
  throw new Error(`prepared_page failed (${error.code || "no code"})`);
});

export const loadPreview = async (slug: string, locale: string, now: Date = new Date()): Promise<ReturnType<typeof previewPage>> => {
  if (Object.hasOwn(PREVIEWS, slug)) return previewPage(slug, locale, now);
  if (!supabaseEnabled || !SLUG.test(slug)) return null;
  const found = record(await readOnline(slug));
  const { username } = found;
  if (typeof username !== "string") return null;
  const verified = found.verified === true;
  const stored = record(found.pages);
  const readable: Partial<Record<(typeof LOCALES)[number], Page>> = {};
  for (const known of LOCALES) {
    const page = parsePage(stored[known]);
    if (page) readable[known] = page;
  }
  const pages = withIdentity(readable, { username, verified });
  const page = Object.hasOwn(pages, locale) ? pages[locale as (typeof LOCALES)[number]] : undefined;
  if (!page) return null;
  const preview: Preview = {
    name: record(found.name),
    username,
    theme: parseTheme(found.theme),
    pages,
    verified,
    ...(found.invited === true ? { invite: { emailSha256: [] } } : {}),
  };
  return { preview, page: withoutThirdParties(filterPublic(page, now)) };
};
