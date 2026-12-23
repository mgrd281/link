import { writeFileSync } from "node:fs";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { it, vi } from "vitest";
import de from "@/messages/de.json";
import en from "@/messages/en.json";
import ar from "@/messages/ar.json";
const FILES = { de, en, ar } as const;
vi.mock("next-intl/server", () => ({ getTranslations: async ({ locale, namespace }: { locale: "de"; namespace?: string }) => createTranslator({ locale, messages: FILES[locale], namespace } as never), setRequestLocale: () => undefined }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, locale: _l, ...p }: { href: string; locale?: string }) => <a href={href} {...p} />, usePathname: () => "/", useRouter: () => ({ push: () => undefined }) }));
vi.mock("next/image", () => ({ default: ({ src, fill: _f, placeholder: _p, sizes: _s, priority: _r, ...p }: Record<string, unknown>) => <img src={typeof src === "string" ? src : (src as { src: string }).src} {...p} /> }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/", useRouter: () => ({}) }));
const { Pricing } = await import("./pricing-summary");
const { Faq } = await import("./faq");
const { Trust } = await import("./trust");
const { Bookings } = await import("./bookings-section");
const { FinalCta } = await import("./final-cta");
const { MarketingFooter } = await import("./footer");
const { MarketingHeader } = await import("./header");
const { PricingPage } = await import("./pages/pricing-page");
const base = { payments: false, statistics: true, publishing: false, tourDates: false, bookings: false };
const page = (locale: "de" | "en" | "ar", node: ReactNode) => `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><meta charset="utf-8"><title>Linkyo</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="app.css"><body class="bg-canvas text-fg font-sans">${renderToStaticMarkup(<NextIntlClientProvider locale={locale} messages={FILES[locale] as never} timeZone="Europe/Berlin">{node}</NextIntlClientProvider>)}</body></html>`;
it("writes", async () => {
  const out = process.env.PICTURE_OUT ?? "";
  for (const locale of ["de", "en", "ar"] as const) {
    for (const [name, state] of [["off", base], ["paid", { ...base, payments: true, bookings: true }]] as const) {
      writeFileSync(`${out}/preise-${name}-${locale}.html`, page(locale, await PricingPage({ locale, state })));
      writeFileSync(`${out}/home-${name}-${locale}.html`, page(locale, <><MarketingHeader wide /><main className="grid grid-cols-1"><Trust state={state} /><Bookings state={state} /><Pricing state={state} /><Faq state={state} /><FinalCta wide /></main><MarketingFooter wide /></>));
    }
  }
}, 60000);
