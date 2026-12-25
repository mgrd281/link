import { hasImage } from "@linkyo/blocks/rules";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { exampleFlow, isExampleFlow } from "@/features/bookings/examples";
import { isPreviewFlow, previewFlow } from "@/features/bookings/previews";
import type { FlowLang } from "@/features/bookings/visitor/flow";
import { BookingFlow } from "@/features/bookings/visitor/flow-view";
import { rowReads } from "@/features/bookings/visitor/server/read";
import { previewPage, PREVIEWS } from "@/features/previews/registry";
import { routing } from "@/i18n/routing";
import { bookingsEnabled } from "@/lib/flags";
import { NOINDEX } from "@/lib/seo";

import "../../../../creator-motion.css";
import "../../../../b/[key]/flow.css";

// Per request: the example's times are computed from now, and its choices live in the address.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The example page behind the flow, in its own language (examples exist in one), or null. */
function examplePage(slug: string) {
  if (!bookingsEnabled || !isExampleFlow(slug)) return null;
  const own = Object.keys(PREVIEWS[slug]?.pages ?? {})[0];
  const found = own ? previewPage(slug, own) : null;
  if (!own || !found) return null;
  const { profile } = found.page;
  const flow = exampleFlow(slug, profile.displayName, hasImage(profile.avatar) ? profile.avatar.src : null);
  return flow ? { own, found, flow } : null;
}

/**
 * A booking preview (features/bookings/previews.ts): a real business's prepared page in the address's own language,
 * its own treatments and hours, nothing invented, or null.
 */
function previewOf(slug: string, locale: string) {
  if (!bookingsEnabled || !isPreviewFlow(slug) || !(routing.locales as readonly string[]).includes(locale)) return null;
  const found = previewPage(slug, locale);
  if (!found) return null;
  const { profile } = found.page;
  const flow = previewFlow(slug, locale as FlowLang, profile.displayName, hasImage(profile.avatar) ? profile.avatar.src : null);
  return flow ? { found, flow } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const preview = previewOf(slug, locale);
  if (preview) {
    const t = await getTranslations({ locale, namespace: "booking.preview" });
    return { title: { absolute: t("metaTitle", { name: preview.found.page.profile.displayName }) }, robots: NOINDEX };
  }
  const example = examplePage(slug);
  if (!example) return { robots: NOINDEX };
  const t = await getTranslations({ locale, namespace: "booking.example" });
  return { title: { absolute: t("metaTitle", { name: example.found.page.profile.displayName }) }, robots: NOINDEX };
}

/**
 * An example flow (ADR 0110 §16, plan B4 item 3): `/<locale>/p/<slug>/termin` for the example pages that carry a
 * booking action. The real three steps on a fictional offer (features/bookings/examples.ts) in the example's look, in
 * the address's language (the switch swaps the prefix); every step says it is an example, and nothing is booked or sent.
 * With bookings off (`NEXT_PUBLIC_BOOKINGS` unset) it does not exist (404).
 */
export default async function ExampleFlowRoute({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const preview = previewOf(slug, locale);
  if (preview) {
    // The preview of a real business: his page in the address's language (the way back leads there), his own
    // booking link as the hand-over on every step, and no form at all (features/bookings/visitor/flow-view.tsx).
    setRequestLocale(locale);
    const { found, flow } = preview;
    return (
      <BookingFlow
        username={slug}
        keyLang={null}
        lang={locale as FlowLang}
        found={{ page: found.page, theme: found.preview.theme, legal: flow.legal, booking: { offer: flow.offer, hours: null } }}
        search={await searchParams}
        example={{ slug, pageLocale: locale, reads: rowReads(flow.rows), preview: { outside: flow.outside, links: flow.links, site: flow.site, unstated: flow.unstated, entries: flow.entries } }}
      />
    );
  }
  const example = examplePage(slug);
  if (!example || !(routing.locales as readonly string[]).includes(locale)) notFound();
  setRequestLocale(locale);
  const { own, found, flow } = example;
  return (
    <BookingFlow
      username={slug}
      keyLang={null}
      lang={locale as FlowLang}
      found={{ page: found.page, theme: found.preview.theme, legal: { name: found.page.profile.displayName, address: "", email: "", phone: "" }, booking: { offer: flow.offer, hours: null } }}
      search={await searchParams}
      example={{ slug, pageLocale: own, reads: rowReads(flow.rows) }}
    />
  );
}
