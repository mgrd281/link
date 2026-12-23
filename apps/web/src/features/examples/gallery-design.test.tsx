import { creatorTokens } from "@linkyo/tokens";
import { isTemplate, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { createTranslator, NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PREVIEWS } from "@/features/previews/registry";
import { clientMessages } from "@/i18n/client-messages";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { designOptions, designsOf, ExampleGallery, type GalleryItem } from "./gallery";
import { CardFace } from "./gallery-card";
import { galleryItems } from "./gallery-items";
import { LOOKS, type Look } from "./looks";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: keyof typeof FILES; namespace: string }) =>
    Promise.resolve(createTranslator({ locale, messages: FILES[locale] as unknown as AbstractIntlMessages, namespace })),
}));

/** The gallery says which design a page is made with, and shows only the pages of one (programme phase D4 item 7). */
const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;

const item = (slug: string, id: string, label: string): GalleryItem => ({
  slug,
  name: slug,
  tagline: "",
  category: "music",
  locale: "de",
  style: {},
  photo: null,
  logo: null,
  hero: "portrait",
  design: { id, label },
  links: [],
  signup: "/signup",
});
const ITEMS = [item("a", "nocturne", "Nocturne"), item("b", "aura", "Aura"), item("c", "nocturne", "Nocturne")];

const html = (locale: Locale, items = ITEMS) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={clientMessages(FILES[locale] as unknown as AbstractIntlMessages, "site")} timeZone="Europe/Berlin">
      <ExampleGallery items={items} intro={null} wall={null} design={FILES[locale].examples.design} />
    </NextIntlClientProvider>,
  );

describe("the design of a page in the gallery", () => {
  it("is on every card, by its name in the design picker, and nothing else of the token file", async () => {
    const { examples, people } = await galleryItems("de");
    expect(examples.length + people.length).toBeGreaterThan(80);
    for (const entry of [...examples, ...people]) {
      const theme = (LOOKS as Record<string, Look>)[entry.slug]?.theme ?? PREVIEWS[entry.slug]?.theme;
      const id = theme?.template;
      expect(isTemplate(id), `${entry.slug} names a design`).toBe(true);
      if (isTemplate(id)) expect(entry.design, entry.slug).toEqual({ id, label: creatorTokens.templates[id].label });
    }
  });

  it("makes one choice per design, by name, with the number of pages behind it", () => {
    const designs = designsOf(ITEMS);
    expect(designs).toEqual([{ id: "aura", label: "Aura" }, { id: "nocturne", label: "Nocturne" }]);
    expect(designOptions(designs, ITEMS)).toEqual([
      { value: "aura", label: "Aura · 1", disabled: false },
      { value: "nocturne", label: "Nocturne · 2", disabled: false },
    ]);
  });

  it("keeps a design without a page in the list, but nobody can choose it", () => {
    expect(designOptions(designsOf(ITEMS), ITEMS.slice(0, 1))).toEqual([
      { value: "aura", label: "Aura · 0", disabled: true },
      { value: "nocturne", label: "Nocturne · 1", disabled: false },
    ]);
  });

  it("offers only designs a page of the gallery has", async () => {
    const { examples, people } = await galleryItems("en");
    const designs = designsOf([...examples, ...people]);
    expect(designs.length).toBeGreaterThan(10);
    expect(designs.length).toBeLessThanOrEqual(TEMPLATE_IDS.length);
    expect(designs.map((design) => design.label)).toEqual(designs.map((design) => design.label).toSorted());
  });

  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: the list stands once for phones and once for wider screens, named and with "all" first`, () => {
      const markup = html(locale);
      const words = FILES[locale].examples.design;
      for (const id of ["examples-design-phone", "examples-design"]) {
        expect(markup, id).toContain(`<label for="${id}" class="text-small font-medium text-fg sr-only">${words.filter}</label>`);
        const list = new RegExp(`<select id="${id}"[^>]*>(.*?)</select>`).exec(markup)?.[1] ?? "";
        expect([...list.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map(([, value, label]) => [value, label])).toEqual([
          ["", words.all],
          ["aura", "Aura · 1"],
          ["nocturne", "Nocturne · 2"],
        ]);
      }
    });

    it(`${locale}: its words come from the server page, not with the website's words`, () => {
      expect((clientMessages(FILES[locale] as unknown as AbstractIntlMessages, "site") as { examples: Record<string, unknown> }).examples).not.toHaveProperty("design");
    });
  }
});

describe("the gallery's cards", () => {
  it("stand in Linkyo's typeface until the visitor moves, each card for itself", () => {
    const markup = html("de");
    expect(markup.match(/<li [^>]*data-fonts="later"/g)).toHaveLength(ITEMS.length);
    expect(markup).not.toMatch(/<ul[^>]*data-fonts/);
  });

  it("are drawn when they come near the screen; the same card elsewhere at once", () => {
    expect(html("de").match(/\[content-visibility:auto\]/g)).toHaveLength(ITEMS.length);
    expect(renderToStaticMarkup(<CardFace item={ITEMS[0] ?? item("a", "aura", "Aura")} label="Musik" />)).not.toContain("content-visibility");
  });

  it("say their number on phones only while something is chosen: the heading has it already", () => {
    expect(html("de")).toMatch(/<p aria-live="polite" class="[^"]*max-sm:sr-only[^"]*">3 Beispielseiten<\/p>/);
  });
});
