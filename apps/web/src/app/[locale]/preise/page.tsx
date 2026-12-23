import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { SITE_COUNTS } from "@/features/examples/looks";
import { sitePageMetadata } from "@/features/marketing/pages/meta";
import { PricingPage } from "@/features/marketing/pages/pricing-page";
import { plainTags } from "@/features/marketing/pages/text";
import { billingQuestions, type MessageRef } from "@/features/marketing/pricing";
import { siteState } from "@/features/marketing/site-state";
import { pricingStructuredData } from "@/features/marketing/structured-data";
import { routing } from "@/i18n/routing";
import { jsonLd } from "@/lib/json-ld";
import { pageDescription } from "@/lib/seo";
import { siteUrl } from "@/lib/site-url";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return sitePageMetadata(locale, "pricing");
}

/** /preise (/en/pricing, /ar/pricing): what Linkyo costs. Static; it reads the build's switches as the home page does. */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  // The prices are formatted for the language: an address that is none (a creator's name) stops here, as on the home page.
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const state = await siteState();
  const t = await getTranslations({ locale });
  const plain = ({ key, values }: MessageRef) => t.markup(`marketing.${key}`, { ...values, ...plainTags });
  const blocks = pricingStructuredData({
    base: siteUrl(),
    locale,
    description: t(pageDescription("", state), SITE_COUNTS),
    names: { free: t("marketing.pricing.free.name"), pro: t("marketing.pricing.pro.name") },
    faq: billingQuestions(state, locale).map(({ q, a }) => ({ q: plain(q), a: plain(a) })),
    state,
  });
  return (
    <PricingPage
      locale={locale}
      state={state}
      structuredData={blocks.map((block) => (
        // The JSON is serialised by jsonLd(): nothing in it can end the script element.
        <script key={String(block["@type"])} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(block) }} />
      ))}
    />
  );
}
