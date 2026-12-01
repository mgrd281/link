import type { Page } from "@linkyo/blocks";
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

// The canvas desktop layout (ADR 0093) on its pilot, Elijah Buchan's page: what the markup promises.
// The pixels are held by e2e/canvas-desktop.spec.ts; every other page's markup by markup-golden.test.ts.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-11-30T12:00:00Z");

function markup(locale: Locale, config: CreatorThemeConfig, blocks?: (page: Page) => Page["blocks"]): string {
  const found = previewPage("elijahbuchan", locale, NOW);
  if (!found) throw new Error(`no ${locale} page`);
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const page = blocks ? { ...found.page, blocks: blocks(found.page) } : found.page;
  const element: ReactNode = createElement(PosterRenderer, { page, theme, projectBase: `/${locale}/p/elijahbuchan` });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

const CLUB: Record<Locale, string> = { en: "10% off your first order", de: "10\u00A0% auf deine erste Bestellung", ar: "خصم 10% على طلبك الأول" };
// The first section's title as its heading closes (the word "Shop" alone is also the Shop link's).
const FIRST_SECTION: Record<Locale, string> = { en: ">Shop</span></h2>", de: ">Shop</span></h2>", ar: ">المتجر</span></h2>" };

describe("canvas desktop on Elijah Buchan's page", () => {
  const theme = PREVIEWS.elijahbuchan?.theme ?? {};

  it("is the pilot: the registry asks for it, the gallery's look does not", () => {
    expect(theme.desktop).toBe("canvas");
    expect(ELIJAH_THEME.desktop).toBeUndefined();
  });

  for (const locale of ["en", "de", "ar"] as const) {
    it(`${locale}: the profile, its links and the sections, in reading order inside one main`, () => {
      const html = markup(locale, theme);
      expect(html).toContain('data-desktop="canvas"');
      expect(html.match(/<main/g)).toHaveLength(1);
      // The compact bar stands before the column, across the window, its row as wide as the canvas from layout.work;
      // it offers Shop (ADR 0094, audit item 21). The order below is the page's without it.
      const bar = /<section [^>]*class="poster-bar[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
      expect(html.indexOf(bar)).toBeLessThan(html.indexOf("<main"));
      expect(bar).toContain("@work:box-content @work:max-w-work @work:px-creator-gutter");
      expect(bar).toMatch(/<a href="https:\/\/buchan\.store\/" data-bar-action="true" data-block="shop"/);
      const page = html.replace(bar, "");
      const at = (needle: string) => {
        const index = page.indexOf(needle);
        expect(index, needle).toBeGreaterThan(-1);
        return index;
      };
      // The name, Shop and the Club stand in the hero's grid, then Share after a hairline, the profiles and the
      // numbers (ADR 0094, audit items 1 and 36), before the sections.
      const order = [
        at("<main"),
        at("data-desk-hero"),
        at("<h1"),
        at('href="https://buchan.store/"'),
        at(CLUB[locale]),
        at('data-hero-share="row"'),
        at('href="https://www.instagram.com/elijah_buchan/"'),
        at("<dl"),
        at('data-hero-share="corner"'),
        at("data-desk-body"),
        at(FIRST_SECTION[locale]),
      ];
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      // The hero: a subgrid of twelve columns and three rows, the photo in the last six. No ambient glow at any
      // width (audit item 31); the corner's Share gives way to the row's from layout.work.
      expect(html).toContain("@work:grid-rows-subgrid");
      expect(html).toContain("@work:grid-rows-[1fr_auto_1fr]");
      expect(html).toContain("@work:col-span-6 @work:col-start-7");
      expect(html).not.toContain("blur-ambient");
      expect(html).toContain('data-hero-share="row" class="w-full min-w-0 items-center justify-end gap-4 hidden @work:flex"');
      // The canvas row is the Share button alone at the actions' end: no hairline before it.
      expect(html).not.toMatch(/data-hero-share="row"[^>]*><span aria-hidden="true" class="h-px/);
      expect(html).toMatch(/data-hero-share="corner" class="[^"]*@work:hidden/);
      // Sections under a hairline, numbered from layout.work.
      expect(html).toContain("@work:border-t @work:border-creator-line");
      expect(html).toMatch(/@work:inline">01<\/span>/);
      // Media across the canvas: four products, the lookbook's bento, the shorts six to a row (no buttons), the video feature.
      expect(html).toContain("@work:grid-cols-4");
      expect(html).toContain("@work:row-span-2");
      // Rows keep 12 px between their cards at every width (ADR 0094, audit item 12).
      expect(html).toContain("@work:w-[calc((100%-5*var(--spacing-3))/6)]");
      expect(html).not.toContain("data-rail-buttons");
      expect(html).toContain("@work:col-span-8");
      expect(html).toMatch(/sizes="\(min-width: 1120px\) 262px, /);
      expect(html).toMatch(/sizes="\(min-width: 1120px\) 548px, /);
    });
  }

  it("below layout.work every video is the shelf's small card, as in the column", () => {
    const canvas = markup("en", theme);
    const column = markup("en", ELIJAH_THEME);
    // Classes without their @work part: what a phone or a tablet gets.
    const narrow = (html: string) => html.replace(/ ?@work:[^\s"]+/g, "");
    const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;
    // The one chip at every video card's foot, "YouTube · 8:05" (audit item 47; no corner over the picture), the large play button on none.
    const chips = /<bdi class="font-semibold[^"]*">YouTube<\/bdi>/g;
    expect(count(column, chips)).toBeGreaterThan(0);
    // The lead draws its chip twice: at the small card's corner below layout.work, in the full card's row from there.
    expect(count(canvas, chips)).toBe(count(column, chips) + 1);
    expect(canvas).not.toMatch(/From <bdi>YouTube<\/bdi>/);
    expect(count(narrow(canvas), /size-control-xl/g)).toBe(count(column, /size-control-xl/g));
    // From layout.work the highlighted first video is the full player card.
    expect(count(canvas, /size-control-md @work:size-control-xl/g)).toBe(1);
    expect(canvas).toContain("absolute inset-x-3 bottom-3 hidden @work:flex");
  });

  it("a page of only its opening links ends at them: no empty body above the footer", () => {
    const html = markup("en", theme, (page) => page.blocks.filter((block) => ["socials", "shop", "club"].includes(block.id)));
    expect(html).toContain('data-desktop="canvas"');
    expect(html).toContain("data-desk-hero");
    expect(html).not.toContain("data-desk-body");
  });

  it("a canvas page without opening links or a contact block keeps Share at the photo's corner from layout.work", () => {
    // No row of actions to close: the corner's Share is the hero's one Share at every width (ADR 0094, audit item 36).
    const html = markup("en", theme, (page) => page.blocks.filter((block) => block.type !== "contact" && !["shop", "club"].includes(block.id)));
    expect(html).toContain('data-desktop="canvas"');
    expect(html).not.toContain("data-hero-links");
    expect(html).not.toContain('data-hero-share="row"');
    const corners = html.match(/data-hero-share="corner" class="[^"]*"/g) ?? [];
    expect(corners).toHaveLength(1);
    expect(corners[0]).not.toContain("@work:hidden");
  });

  it("without the key the page is the column, as on every other page", () => {
    const html = markup("en", ELIJAH_THEME);
    expect(html).not.toContain("data-desktop");
    expect(html).not.toContain("data-desk-hero");
    expect(html).not.toContain("@work:grid-rows-subgrid");
    expect(html).not.toContain("@work:hidden");
    // The column's hero opens with his actions (ADR 0094, audit item 1): Shop inside it, in <main>.
    expect(html.indexOf("<main")).toBeLessThan(html.indexOf("<header"));
    expect(html.indexOf('href="https://buchan.store/"')).toBeLessThan(html.indexOf("</header>"));
    // And it keeps the column's ambient glow, at the smallest picture (audit item 31).
    expect(html).toMatch(/sizes="96px"[^>]*class="[^"]*blur-ambient|class="[^"]*blur-ambient[^"]*"[^>]*sizes="96px"/);
  });
});
