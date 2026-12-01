import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ELIJAH_THEME } from "@/features/previews/elijah";
import { PREVIEWS, previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";
import { cardSales, unsold } from "./sections";

// A highlighted card that leads where a product on the page leads sells it (ADR 0094, audit item 8): its picture is
// square, its words end in "Shop the {title} · {price}" read from the product, and the product is not drawn again.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-12-01T12:00:00Z");

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));

const base = { visible: true, highlight: false } as const;
const card = (id: string, url: string, highlight = true): BlockOf<"card"> => ({
  ...base,
  id,
  type: "card",
  highlight,
  title: "Neu: der Hoodie",
  description: "Schwer, weich, in Berlin genäht.",
  url,
  image: { src: "sample:mila-hero", alt: "Der Hoodie" },
});
const product = (id: string, url: string, price: number, extra: Partial<BlockOf<"product">> = {}): BlockOf<"product"> => ({
  ...base,
  id,
  type: "product",
  title: id === "hoodie" ? "Hoodie" : `Teil ${id}`,
  price,
  currency: "EUR",
  url,
  image: { src: "sample:short-1", alt: id },
  ...extra,
});

const HOODIE = "https://shop.example.com/products/hoodie";
const blocks = (price = 45, extra: Partial<BlockOf<"product">> = {}): Block[] => [
  { ...base, id: "shop", type: "header", title: "Shop" },
  card("drop", HOODIE),
  product("hoodie", `${HOODIE}/`, price, extra),
  product("cap", "https://shop.example.com/products/cap", 25),
  product("socks", "https://shop.example.com/products/socks", 12),
];

const page = (locale: Locale, content: Block[]): Page => ({
  profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, hero: { src: "sample:mila-hero", alt: "Mila" }, verified: false, locale },
  blocks: content,
});

const render = (locale: Locale, content: Block[], config: CreatorThemeConfig = { template: "atelier" }, preview = false): string =>
  html(createElement(PosterRenderer, { page: page(locale, content), theme: resolveCreatorTheme(config, { rtlScript: locale === "ar" }), preview }), locale);

/** The card's own markup: from its link to the link's end. */
const cardOf = (markup: string, url = HOODIE): string => new RegExp(`<a href="${url}" class="grid overflow-hidden[\\s\\S]*?</a>`).exec(markup)?.[0] ?? "";
/** The card's last line as a visitor reads it. */
const line = (markup: string): string =>
  (/<span data-block="[^"]+" class="justify-self-start[\s\S]*?<\/svg><\/span><\/span>/.exec(markup)?.[0] ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

describe("what a card sells", () => {
  it("is the first product at the card's address, whatever its scheme, www, closing slash or fragment", () => {
    for (const url of [`${HOODIE}/`, "http://shop.example.com/products/hoodie", "https://www.shop.example.com/products/hoodie#size", HOODIE]) {
      const sales = cardSales([card("drop", HOODIE), product("hoodie", url, 45)]);
      expect(sales.get("drop")?.id, url).toBe("hoodie");
    }
    // The product may stand before the card; the first one counts.
    expect(cardSales([product("first", HOODIE, 40), card("drop", HOODIE), product("second", HOODIE, 45)]).get("drop")?.id).toBe("first");
  });

  it("is nothing for another address, another query, a card in a row of cards, or a product another card sells", () => {
    expect(cardSales([card("drop", HOODIE), product("cap", "https://shop.example.com/products/cap", 25)]).size).toBe(0);
    expect(cardSales([card("drop", `${HOODIE}?variant=2`), product("hoodie", `${HOODIE}?variant=1`, 45)]).size).toBe(0);
    expect(cardSales([card("row", HOODIE, false), product("hoodie", HOODIE, 45)]).size).toBe(0);
    const twice = cardSales([card("one", HOODIE), card("two", HOODIE), product("hoodie", HOODIE, 45)]);
    expect([...twice.keys()]).toEqual(["one"]);
    expect(cardSales([card("drop", HOODIE)]).size).toBe(0);
  });

  it("leaves the sold product out of what the page draws on its own, and everything else in its order", () => {
    const content = blocks();
    expect(unsold(content, cardSales(content)).map((block) => block.id)).toEqual(["shop", "drop", "cap", "socks"]);
    const none = [card("drop", "https://example.com/news"), product("cap", "https://shop.example.com/products/cap", 25)];
    expect(unsold(none, cardSales(none))).toBe(none);
  });
});

describe("a card that sells a product", () => {
  it("ends in the product's title and price, set as a link, in de, en and ar", () => {
    const expected: Record<Locale, string> = { en: "Shop the Hoodie · €45", de: "Hoodie shoppen · 45 €", ar: "تسوّق Hoodie · \u200F45 €" };
    for (const locale of ["en", "de", "ar"] as const) {
      const markup = cardOf(render(locale, blocks()));
      expect(line(markup).replace(/\u00A0/g, " "), locale).toBe(expected[locale]);
      // The price reads left to right, glued to the arrow; the title is isolated; the arrow mirrors in Arabic.
      expect(markup).toMatch(/<span class="whitespace-nowrap"><bdi dir="ltr">[^<]+<\/bdi> <svg[^>]*class="[^"]*inline"/);
      expect(markup).toContain("<bdi>Hoodie</bdi>");
      expect(markup).toContain('data-icon-dir="mirror"');
      // The body colour, bold, and the muted colour while the card is under the pointer (never with motion forced on).
      expect(markup).toContain("text-body font-semibold text-creator-accent-text transition-colors duration-micro group-hover:text-creator-fg motion-reduce:transition-none");
    }
  });

  it("takes the price from the product, never from the card's words", () => {
    expect(line(cardOf(render("en", blocks(59))))).toBe("Shop the Hoodie · €59");
    expect(line(cardOf(render("en", blocks(45, { currency: "USD" }))))).toBe("Shop the Hoodie · $45");
  });

  it("is square, its title balanced, and the product is drawn in it, not again as a tile", () => {
    const markup = render("en", blocks());
    const drop = cardOf(markup);
    expect(drop).toContain('<span class="relative aspect-square">');
    expect(drop).not.toContain("aspect-video");
    expect(drop).toContain("font-creator-display text-h3 leading-tight text-balance");
    // The line names the product's block (a tap on the card still counts for the card: the link is the card).
    expect(drop).toContain('<span data-block="hoodie"');
    expect(markup.match(/data-block="hoodie"/g)).toHaveLength(1);
    expect(markup).toContain('<li data-block="cap"');
    expect(markup).toContain('<li data-block="socks"');
    expect(markup).not.toContain(`<a href="${HOODIE}/"`);
  });

  it("labels the card as advertising when the product it sells is", () => {
    expect(cardOf(render("de", blocks(45, { affiliate: true })))).toContain(">Anzeige</span>");
    expect(cardOf(render("de", blocks()))).not.toContain(">Anzeige</span>");
  });

  it("lets the dashboard find the product in the card", () => {
    const markup = render("de", blocks(), { template: "atelier" }, true);
    expect(markup).toMatch(/data-block-ids="drop hoodie"/);
  });

  it("stands on half the canvas from layout.work, on the products' lines (six columns and their gaps)", () => {
    const drop = cardOf(render("en", blocks(), { template: "atelier", desktop: "canvas" }));
    expect(drop).toContain("group @work:grid-cols-12 @work:items-center @work:gap-x-6");
    expect(drop).toContain('<span class="relative aspect-square @work:col-span-6 @work:overflow-hidden">');
    expect(drop).toContain("@work:col-span-6 @work:gap-3 @work:p-10");
    expect(drop).toMatch(/sizes="\(min-width: 1120px\) 548px, /);
  });

  it("a card that sells nothing stays as it was: 16:9, seven columns on the canvas, no line", () => {
    const content: Block[] = [card("news", "https://example.com/news"), product("cap", "https://shop.example.com/products/cap", 25)];
    const plain = cardOf(render("en", content), "https://example.com/news");
    expect(plain).toContain('<span class="relative aspect-video">');
    expect(plain).not.toContain("justify-self-start pt-2");
    const desk = cardOf(render("en", content, { template: "atelier", desktop: "canvas" }), "https://example.com/news");
    expect(desk).toContain("group @work:grid-cols-12 @work:items-center\"");
    expect(desk).toContain('<span class="relative aspect-video @work:col-span-7 @work:overflow-hidden">');
  });
});

describe("Elijah Buchan's rain card (audit item 8)", () => {
  const theme = PREVIEWS.elijahbuchan?.theme ?? {};
  const expected: Record<Locale, string> = {
    en: "Shop the Black Rain Jacket · €139",
    de: "Schwarze Regenjacke shoppen · 139 €",
    ar: "تسوّق سترة المطر السوداء · \u200F139 €",
  };
  for (const locale of ["en", "de", "ar"] as const) {
    it(`${locale}: leads Shop, square, and ends in the black jacket's price; four tiles under it`, () => {
      const found = previewPage("elijahbuchan", locale, NOW);
      if (!found) throw new Error("no page");
      for (const config of [ELIJAH_THEME, theme]) {
        const markup = html(createElement(PosterRenderer, { page: found.page, theme: resolveCreatorTheme(config, { rtlScript: locale === "ar" }) }), locale);
        const rain = cardOf(markup, "https://buchan.store/products/cheetah-rain-jacket-water-reactive");
        expect(rain).toContain("aspect-square");
        expect(line(rain).replace(/\u00A0/g, " ")).toBe(expected[locale]);
        expect(markup.match(/<li data-block="product-/g)).toHaveLength(4);
        expect(markup).not.toContain('<li data-block="product-rain-jacket-black"');
      }
    });
  }
});
