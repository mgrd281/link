import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { flowAddress } from "@/features/bookings/address";
import { bookingRoute } from "@/features/bookings/server/address-route";
import { BookingFlow } from "@/features/bookings/visitor/flow-view";
import { routing } from "@/i18n/routing";
import { NOINDEX } from "@/lib/seo";
import { siteUrl } from "@/lib/site-url";

// Per request: the flag, the page, the offer and the free times decide, and nothing here may be cached (`no-store`).
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const route = await bookingRoute(key, "termin");
  if (route.kind !== "flow") return { robots: NOINDEX };
  const language = route.language ?? routing.defaultLocale;
  const t = await getTranslations({ locale: language, namespace: "booking.flow" });
  // No address of the flow travels on in a Referer (the receipt, the chosen time): next.config.ts sends `strict-origin`
  // for every address of the flow (ADR 0110 §8; the origin alone, so the forms without JavaScript keep their Origin).
  return { metadataBase: siteUrl(), title: t("metaTitle", { name: route.found.page.profile.displayName }), robots: NOINDEX };
}

/**
 * `/<username>/termin` (rewritten here by proxy.ts, whatever the bookings flag says; ADR 0110 §1): a project renamed
 * from the word keeps its old address (308) while bookings are off, or on without an offer; an unknown address is the
 * creator page's 404; otherwise this is the booking flow (features/bookings/visitor/flow-view.tsx), in the language the
 * key names or else the page's own. Its step-3 forms post to the flow's server action, whose answer is this page.
 */
export default async function BookingFlowRoute({ params, searchParams }: Props) {
  const { key } = await params;
  const route = await bookingRoute(key, "termin");
  if (route.kind === "missing") notFound();
  if (route.kind === "moved") permanentRedirect(`/${route.username}/${route.slug}`);
  const { username, found } = route;
  const pageLanguage = found.page.profile.locale;
  const search = await searchParams;
  // No language in the address: the page's. The root layout knows only the key, so a page in another language than
  // the root's default leads to the same address with its language named (the query kept).
  if (route.language === null && pageLanguage !== routing.defaultLocale) redirect(flowAddress(username, pageLanguage, search));
  const language = route.language ?? routing.defaultLocale;
  setRequestLocale(language);
  return <BookingFlow username={username} keyLang={route.language} lang={language} found={found} search={search} />;
}
