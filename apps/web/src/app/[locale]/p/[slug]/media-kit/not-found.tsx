import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { KitNotFound } from "@/features/creator/kit-not-found-lazy";
import { MarkMissing } from "@/features/vitals/missing-mark";
import { routing } from "@/i18n/routing";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { title: "Linkyo", robots: NOINDEX };

/**
 * A prepared or example page without a media kit (ADR 0095): Linkyo's calm page with the way to the page. Status
 * 404. Its code loads with this page only (ADR 0008).
 *
 * It reads nothing from the request: Next renders a segment's not-found element with every page of the segment, so
 * `getLocale()` here would make the kit itself a dynamic page (as `app/[locale]/not-found.tsx` explains). Its two
 * lines come in each language, and the page picks the address's own.
 */
export default async function ExampleKitNotFound() {
  const words = Object.fromEntries(
    await Promise.all(
      routing.locales.map(async (locale) => {
        const t = await getTranslations({ locale, namespace: "mediaKit.notFound" });
        return [locale, { title: t("title"), back: t("back") }] as const;
      }),
    ),
  );
  return (
    <MarkMissing>
      <KitNotFound words={words} fallback={routing.defaultLocale} />
    </MarkMissing>
  );
}
