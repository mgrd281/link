import type { Metadata } from "next";
import { getLocale } from "next-intl/server";

import { MissingCreatorPage } from "@/features/creator/missing-page";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { title: "Linkyo", robots: NOINDEX };

/**
 * An address nobody has (yet): Linkyo's own calm page, in the language of the layout around it, with
 * the way to make one. Answered with status 404. Its code loads with this page only (ADR 0008).
 */
export default async function CreatorNotFound() {
  return <MissingCreatorPage locale={await getLocale()} />;
}
