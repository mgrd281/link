import { PRICES, VAT_MODE } from "@/features/payments/prices";

import type { SiteState } from "./pricing";

/** A question and its answer as plain text. */
export interface QuestionAndAnswer {
  q: string;
  a: string;
}

/**
 * The home page's structured data for search engines (schema.org JSON-LD), one block each: who runs
 * the site (Organization), the site (WebSite), the product with what can be had today
 * (SoftwareApplication with its Offers) and the questions answered on the page (FAQPage). Written into
 * the page with `jsonLd()` (lib/json-ld.ts). Pure, so lib tests parse what the page writes.
 *
 * Offers name only what can be had today: the free plan always; Pro only once payments are on (the
 * page service is a service, not the software), its VAT as the price configuration shows it
 * (`VAT_MODE`). No contact data: the Impressum carries it.
 */
export interface StructuredDataInput {
  /** The site's origin, e.g. https://linkyo.app. */
  base: URL;
  locale: string;
  /** The product in one sentence (the home page's own meta description). */
  description: string;
  /** Offer names, in the visitor's language. */
  names: { free: string; pro: string };
  /** The questions the page itself shows, word for word. */
  faq: readonly QuestionAndAnswer[];
  state: SiteState;
}

const CONTEXT = "https://schema.org";

/** A price in schema.org's form: euros with a point and two decimals ("8.00"). */
const euros = (cents: number) => (cents / 100).toFixed(2);

/** What can be had today, as schema.org Offers: the free plan always, Pro once payments are on. */
function offersOf({ base, locale, names, state }: Pick<StructuredDataInput, "base" | "locale" | "names" | "state">): Record<string, unknown>[] {
  const at = (path: string) => new URL(path, base).toString();
  const offers: Record<string, unknown>[] = [{ "@type": "Offer", name: names.free, price: "0", priceCurrency: "EUR", url: at(`/${locale}/signup`) }];
  if (state.payments) {
    const pro = PRICES["pro-monthly"];
    offers.push({
      "@type": "Offer",
      name: names.pro,
      price: euros(pro.amountCents),
      priceCurrency: pro.currency,
      url: at(`/${locale}/checkout/pro`),
      priceSpecification: { "@type": "UnitPriceSpecification", price: euros(pro.amountCents), priceCurrency: pro.currency, valueAddedTaxIncluded: VAT_MODE === "standard19", unitCode: "MON" },
    });
  }
  return offers;
}

/** The product with its offers: the same block (`@id`) on the home page and on /preise. */
function softwareApplication(input: Omit<StructuredDataInput, "faq">): Record<string, unknown> {
  const at = (path: string) => new URL(path, input.base).toString();
  return {
    "@context": CONTEXT,
    "@type": "SoftwareApplication",
    "@id": at("/#software"),
    name: "Linkyo",
    url: at(`/${input.locale}`),
    description: input.description,
    applicationCategory: "DesignApplication",
    operatingSystem: "Web",
    inLanguage: input.locale,
    publisher: { "@id": at("/#organization") },
    offers: offersOf(input),
  };
}

/** Without the word joiner that keeps "E-Mail" on one line on the page (U+2060). */
const words = (text: string) => text.replaceAll("\u2060", "");

/** Questions as the page shows them, word for word. */
const faqPage = (locale: string, faq: readonly QuestionAndAnswer[]): Record<string, unknown> => ({
  "@context": CONTEXT,
  "@type": "FAQPage",
  inLanguage: locale,
  mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: words(q), acceptedAnswer: { "@type": "Answer", text: words(a) } })),
});

/** Who runs the site: named by the other blocks (`publisher`), so it stands beside them on both pages. */
const organizationOf = (at: (path: string) => string): Record<string, unknown> => ({ "@context": CONTEXT, "@type": "Organization", "@id": at("/#organization"), name: "Linkyo", url: at("/"), logo: at("/apple-icon.png") });

/** /preise: the product with its offers, and the questions about paying and cancelling, which only this page answers. */
export function pricingStructuredData(input: StructuredDataInput): Record<string, unknown>[] {
  return [organizationOf((path) => new URL(path, input.base).toString()), softwareApplication(input), faqPage(input.locale, input.faq)];
}

export function homeStructuredData(input: StructuredDataInput): Record<string, unknown>[] {
  const { base, locale, faq } = input;
  const at = (path: string) => new URL(path, base).toString();
  const home = at(`/${locale}`);
  const organization = organizationOf(at);
  const website = {
    "@context": CONTEXT,
    "@type": "WebSite",
    "@id": at("/#website"),
    name: "Linkyo",
    url: home,
    inLanguage: locale,
    publisher: { "@id": organization["@id"] },
  };
  return [organization, website, softwareApplication(input), faqPage(locale, faq)];
}
