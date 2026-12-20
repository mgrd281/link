import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { CreatorNotFoundScreen } from "@/features/creator/not-found-lazy";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { title: "Linkyo", robots: NOINDEX };

/**
 * `/<username>/termin` or `…/termine` with nothing to show (ADR 0110 §1): the creator page's own 404, in the language
 * of the layout around it. Answered with status 404.
 */
export default async function BookingNotFound() {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: "creator.notFound" });
  return <CreatorNotFoundScreen title={t("title")} body={t("body")} cta={t("cta")} href={`/${locale}/signup`} />;
}
