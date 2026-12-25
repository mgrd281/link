import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { EXAMPLE_FLOW_SLUGS } from "@/features/bookings/examples";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { categoryRow, ExampleGallery, type Bookable, type GalleryItem } from "./gallery";
import { CATEGORIES } from "./looks";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));

/** The gallery's category "Terminbuchung" (ADR 0110 §16): there with the prop, no trace of it without. */
const FILES = { de, en, ar } as const;
const item = (slug: string, category: GalleryItem["category"]): GalleryItem => ({ slug, name: slug, tagline: "", category, locale: "de", style: {}, photo: null, logo: null, hero: "portrait", design: { id: "nocturne", label: "Nocturne" }, links: [], signup: "/signup" });
/** Two that can be booked, and two that cannot (a lawyer's page has the link of its own tool). */
const ITEMS = [item("juno-kade", "music"), item("moritz-albrecht", "business"), item("mira-sol", "creators"), item("sarah-neumann", "local")];

const html = (locale: keyof typeof FILES, bookable?: Bookable) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={FILES[locale]} timeZone="Europe/Berlin">
      <ExampleGallery items={ITEMS} intro={null} wall={null} design={FILES[locale].examples.design} {...(bookable ? { bookable } : {})} />
    </NextIntlClientProvider>,
  );
/** The category row's chips as "word count". */
const chips = (markup: string) => [...markup.matchAll(/<button[^>]*aria-pressed="(?:true|false)"[^>]*>(?:(?!<\/button>).)*?<\/svg>([^<]+)<span[^>]*>(\d+)<\/span><\/button>/g)].map(([, word, count]) => `${word ?? ""} ${count ?? ""}`);

describe("the gallery's category Terminbuchung", () => {
  it("stands after the portfolios, and only where a build has it", () => {
    expect(categoryRow(false)).toEqual(["all", ...CATEGORIES]);
    expect(categoryRow(true).filter((key) => key !== "bookings")).toEqual(categoryRow(false));
    expect(categoryRow(true)[categoryRow(true).indexOf("bookings") - 1]).toBe("portfolio");
  });

  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: shows its word and how many example pages can be booked, and nothing of it without the prop`, () => {
      const label = FILES[locale].booking.block.name;
      const on = html(locale, { label, slugs: EXAMPLE_FLOW_SLUGS });
      const off = html(locale);
      expect(chips(on)).toContain(`${label} 2`);
      expect(chips(on).filter((chip) => chip !== `${label} 2`)).toEqual(chips(off));
      expect(chips(off)).toHaveLength(CATEGORIES.length + 1);
      expect(off).not.toContain(label);
    });
  }
});
