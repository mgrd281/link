import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { KitNotFound } from "@/features/creator/kit-not-found-lazy";
import { routing } from "@/i18n/routing";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { title: "Linkyo", robots: NOINDEX };

/**
 * A media kit that is not there at `/<username>/media-kit` (ADR 0095): switched off, never made, hidden by the team,
 * on a paused page, or a name nobody has. Linkyo's calm page with the way to the page, in the page's language (the
 * layout around it speaks it). Status 404. Its code loads with this page only (ADR 0008).
 *
 * It reads nothing from the request, as the prepared pages' kit does not (`app/[locale]/p/[slug]/media-kit`): its two
 * lines come in each language, and the page picks the one the layout's provider speaks.
 */
export default async function CreatorKitNotFound() {
  const words = Object.fromEntries(
    await Promise.all(
      routing.locales.map(async (locale) => {
        const t = await getTranslations({ locale, namespace: "mediaKit.notFound" });
        return [locale, { title: t("title"), back: t("back") }] as const;
      }),
    ),
  );
  return <KitNotFound words={words} fallback={routing.defaultLocale} />;
}
