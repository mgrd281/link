import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { flowAddress } from "@/features/bookings/address";
import { bookingRoute } from "@/features/bookings/server/address-route";
import { routing } from "@/i18n/routing";
import { NOINDEX } from "@/lib/seo";
import { siteUrl } from "@/lib/site-url";

// Per request: the flag, the page, the offer and the renamed projects decide, and nothing here may be cached.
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
  return { metadataBase: siteUrl(), title: t("metaTitle", { name: route.found.page.profile.displayName }), robots: NOINDEX };
}

/**
 * `/<username>/termin` (rewritten here by proxy.ts, whatever the bookings flag says; ADR 0110 §1): a project renamed
 * from the word keeps its old address (308) while bookings are off, or on without an offer; an unknown address is the
 * creator page's 404; otherwise this is the booking flow, in the language the key names or else the page's own.
 *
 * The flow's steps arrive with phase B4 (ADR 0110 §8). Until then the flow's root shows its title, the creator's name
 * and the way back, and, without an offer, that bookings are not possible right now: no control that does nothing.
 */
export default async function BookingFlowRoute({ params, searchParams }: Props) {
  const { key } = await params;
  const route = await bookingRoute(key, "termin");
  if (route.kind === "missing") notFound();
  if (route.kind === "moved") permanentRedirect(`/${route.username}/${route.slug}`);
  const { username, found } = route;
  const pageLanguage = found.page.profile.locale;
  // No language in the address: the page's. The root layout knows only the key, so a page in another language than
  // the root's default leads to the same address with its language named (the query kept).
  if (route.language === null && pageLanguage !== routing.defaultLocale) redirect(flowAddress(username, pageLanguage, await searchParams));
  const language = route.language ?? routing.defaultLocale;
  setRequestLocale(language);
  const t = await getTranslations({ locale: language, namespace: "booking.flow" });
  const name = found.page.profile.displayName;
  const offer = found.booking?.offer ?? null;
  return (
    <main id="main" data-booking-flow={offer ? "offer" : "unavailable"} className="mx-auto grid min-h-dvh w-full max-w-prose content-center gap-4 bg-canvas px-5 py-16 text-fg">
      <h1 className="text-h2 font-semibold text-balance">{t("title")}</h1>
      <p className="text-body-lg text-pretty">
        <bdi>{name}</bdi>
      </p>
      {offer ? null : <p className="text-body text-pretty text-fg-secondary">{t("unavailable")}</p>}
      <p>
        <a href={`/${username}`} className="inline-flex min-h-touch-target items-center text-body font-semibold text-link transition-colors duration-micro hover:text-fg focus-visible:focus-ring">
          {t("back", { name })}
        </a>
      </p>
    </main>
  );
}
