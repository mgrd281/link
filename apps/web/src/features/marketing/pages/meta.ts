import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { SITE_COUNTS } from "@/features/examples/looks";
import { pageCard } from "@/features/share/page-card";
import { localeAlternates, pageDescription, UNDER_REVIEW } from "@/lib/seo";

import { siteState } from "../site-state";
import { SITE_PAGES, type SitePageKey } from "./site-pages";

/**
 * A site page's title, description and language versions. The description is the one lib/seo.ts
 * names for the path as this build counts pages (`pageDescription`), so the uniqueness test reads
 * what the page says.
 */
export async function sitePageMetadata(locale: string, page: SitePageKey): Promise<Metadata> {
  const path = SITE_PAGES[page];
  const t = await getTranslations({ locale });
  return {
    title: { absolute: t(`sitePages.${page}.meta.title`) },
    description: t(pageDescription(path, await siteState()), SITE_COUNTS),
    alternates: localeAlternates(path, locale),
    ...(UNDER_REVIEW.includes(path) ? { robots: { index: false, follow: true } } : {}),
  };
}

/** A site page's link preview: its name and title on the site's teal card (features/share/page-card.tsx). */
export async function sitePageImage(locale: string, page: SitePageKey) {
  const t = await getTranslations({ locale, namespace: `sitePages.${page}` });
  return pageCard({ kicker: t("eyebrow"), title: t("title"), rtl: locale === "ar" });
}
