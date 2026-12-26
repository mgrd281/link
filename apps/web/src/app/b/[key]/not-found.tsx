import type { Metadata } from "next";
import { getLocale } from "next-intl/server";

import { MissingCreatorPage } from "@/features/creator/missing-page";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { title: "Linkyo", robots: NOINDEX };

/**
 * `/<username>/termin` or `…/termine` with nothing to show (ADR 0110 §1): the creator page's own 404, in the language
 * of the layout around it. Answered with status 404.
 */
export default async function BookingNotFound() {
  return <MissingCreatorPage locale={await getLocale()} />;
}
