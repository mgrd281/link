import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { VAT_MODE } from "@/features/payments/prices";
import { jsonLd } from "@/lib/json-ld";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { billingQuestions, faqQuestions, type MessageRef, type SiteState } from "./pricing";
import { homeStructuredData, pricingStructuredData } from "./structured-data";

/**
 * The home page's JSON-LD, built as app/[locale]/page.tsx builds it and parsed back from what the page
 * writes: Organization, WebSite, SoftwareApplication with an Offer for what can be had today, and
 * FAQPage from the FAQ the page shows. /preise writes the same product and the billing questions.
 */
const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;
const base = new URL("https://linkyo.example");

/** The translator without its key types: the keys are built by the model. */
interface Loose {
  (key: string): string;
  markup(key: string, values: Record<string, string | number | ((chunks: string) => string)>): string;
}

function build(locale: Locale, state: SiteState) {
  const t = createTranslator({ locale, messages: FILES[locale], namespace: "marketing" }) as unknown as Loose;
  // Search engines get the words without the joiner that keeps "E-Mail" on one line on the page (U+2060).
  const plain = ({ key, values }: MessageRef) => t.markup(key, { ...values, bdi: (chunks: string) => chunks }).replaceAll("\u2060", "");
  const faq = faqQuestions(state, locale).map(({ q, a }) => ({ q: plain(q), a: plain(a) }));
  const billing = billingQuestions(state, locale).map(({ q, a }) => ({ q: plain(q), a: plain(a) }));
  const input = { base, locale, description: "Linkyo", names: { free: t("pricing.free.name"), pro: t("pricing.pro.name") }, state };
  const blocks = homeStructuredData({ ...input, faq });
  const prices = pricingStructuredData({ ...input, faq: billing });
  // What the page writes, read back as a search engine reads it.
  const read = (list: Record<string, unknown>[]) => list.map((block) => JSON.parse(jsonLd(block)) as Record<string, unknown>);
  return { faq, billing, parsed: read(blocks), prices: read(prices) };
}

const byType = (blocks: Record<string, unknown>[], type: string) => blocks.find((block) => block["@type"] === type);

describe("home page structured data", () => {
  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: four blocks that parse, each in schema.org's context`, () => {
      const { parsed } = build(locale, { payments: false, statistics: true, publishing: true, tourDates: true, bookings: false, fans: true });
      expect(parsed.map((block) => block["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication", "FAQPage"]);
      for (const block of parsed) expect(block["@context"]).toBe("https://schema.org");
    });

    it(`${locale}: the organization and the site name Linkyo and its addresses`, () => {
      const { parsed } = build(locale, { payments: false, statistics: true, publishing: true, tourDates: true, bookings: false, fans: true });
      const organization = byType(parsed, "Organization");
      expect(organization).toMatchObject({ name: "Linkyo", url: "https://linkyo.example/", logo: "https://linkyo.example/apple-icon.png" });
      expect(byType(parsed, "WebSite")).toMatchObject({ name: "Linkyo", url: `https://linkyo.example/${locale}`, inLanguage: locale, publisher: { "@id": organization?.["@id"] } });
    });

    it(`${locale}: the FAQ is the page's own, question by question`, () => {
      const { parsed, faq } = build(locale, { payments: false, statistics: true, publishing: true, tourDates: true, bookings: false, fans: true });
      const page = byType(parsed, "FAQPage") as { mainEntity: { "@type": string; name: string; acceptedAnswer: { "@type": string; text: string } }[] };
      expect(page.mainEntity).toHaveLength(faq.length);
      expect(page.mainEntity.length).toBeLessThanOrEqual(5);
      page.mainEntity.forEach((entry, index) => {
        expect(entry["@type"]).toBe("Question");
        expect(entry.name).toBe(faq[index]?.q);
        expect(entry.acceptedAnswer).toEqual({ "@type": "Answer", text: faq[index]?.a });
        expect(entry.name + entry.acceptedAnswer.text).not.toMatch(/[{}<>]/);
      });
    });
  }

  it("/preise: the home page's product with its offers, and the billing questions, none of which the home page asks", () => {
    for (const locale of ["de", "en", "ar"] as const)
      for (const payments of [false, true]) {
        const { parsed, prices, faq, billing } = build(locale, { payments, statistics: true, publishing: false, tourDates: false, bookings: false, fans: false });
        expect(prices.map((block) => block["@type"])).toEqual(["Organization", "SoftwareApplication", "FAQPage"]);
        expect(prices[0]).toEqual(byType(parsed, "Organization"));
        expect(prices[1]).toEqual(byType(parsed, "SoftwareApplication"));
        expect((prices[2] as { mainEntity: { name: string }[] }).mainEntity.map(({ name }) => name)).toEqual(billing.map(({ q }) => q));
        expect(billing.filter(({ q }) => faq.some((entry) => entry.q === q))).toEqual([]);
      }
  });

  it("offers only the free plan while nothing can be bought", () => {
    const { parsed } = build("de", { payments: false, statistics: true, publishing: true, tourDates: true, bookings: false, fans: true });
    const application = byType(parsed, "SoftwareApplication") as { offers: Record<string, unknown>[]; name: string; operatingSystem: string; applicationCategory: string };
    expect(application).toMatchObject({ name: "Linkyo", operatingSystem: "Web", applicationCategory: "DesignApplication" });
    expect(application.offers).toEqual([{ "@type": "Offer", name: "Free", price: "0", priceCurrency: "EUR", url: "https://linkyo.example/de/signup" }]);
  });

  it("adds Pro's monthly offer, VAT included, once it can be bought", () => {
    const { parsed } = build("de", { payments: true, statistics: true, publishing: true, tourDates: true, bookings: false, fans: true });
    const application = byType(parsed, "SoftwareApplication") as { offers: Record<string, unknown>[] };
    expect(application.offers).toHaveLength(2);
    expect(application.offers[1]).toMatchObject({
      "@type": "Offer",
      name: "Pro",
      price: "8.00",
      priceCurrency: "EUR",
      url: "https://linkyo.example/de/checkout/pro",
      // VAT as the price configuration shows it (VAT_MODE): included with the standard rate.
      priceSpecification: { "@type": "UnitPriceSpecification", price: "8.00", unitCode: "MON", valueAddedTaxIncluded: VAT_MODE === "standard19" },
    });
  });

  it("claims nothing of bookings: the blocks are the same with bookings live and off (plan B8)", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const off: SiteState = { payments: false, statistics: true, publishing: true, tourDates: false, bookings: false, bookingReminders: false, fans: false };
      expect(build(locale, { ...off, bookings: true, bookingReminders: true }).parsed, locale).toEqual(build(locale, off).parsed);
      expect(JSON.stringify(build(locale, off).parsed), locale).not.toMatch(/Terminbuchung|[Aa]ppointment booking|حجز المواعيد/);
    }
  });
});
