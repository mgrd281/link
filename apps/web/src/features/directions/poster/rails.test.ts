import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";

// Sideways rails that snap: the first picture starts at the page's gutter, so a snap point must sit
// there too. Without scroll padding the first item's snap point lies one gutter further along, and
// Chromium sometimes re-snaps to it once pictures load: the rail then jumps by the gutter, its first
// picture flush with the screen edge (seen on /de/p/messi at 390 px in one capture of ten).

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

const html = (element: ReactNode, locale: "de" | "ar" | "en"): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: locale === "ar" ? ar : locale === "en" ? en : de, timeZone: "Europe/Berlin", children: element }));

const gallery: BlockOf<"gallery"> = {
  id: "moments",
  type: "gallery",
  title: "Momente",
  visible: true,
  highlight: false,
  images: [
    { src: "sample:mila-hero", alt: "Erstes Bild" },
    { src: "sample:event-berlin", alt: "Zweites Bild" },
    { src: "sample:short-1", alt: "Drittes Bild" },
  ],
};

const page = (locale: "de" | "ar"): Page => ({
  profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, verified: false, locale },
  blocks: [gallery],
});

/** The class lists of every element that snaps sideways. */
const snappingScrollers = (markup: string): string[] => [...markup.matchAll(/class="([^"]*\bsnap-x\b[^"]*)"/g)].map((match) => match[1] ?? "");

describe("sideways rails that snap", () => {
  for (const template of ["daylight", "nocturne", "marquee", "mono"] as const) {
    for (const locale of ["de", "ar"] as const) {
      it(`${template} (${locale}): the gallery rail's snap points start at the gutter`, () => {
        const markup = html(createElement(PosterRenderer, { page: page(locale), theme: resolveCreatorTheme({ template }, { rtlScript: locale === "ar" }) }), locale);
        const scrollers = snappingScrollers(markup);
        expect(scrollers.length, "the gallery is a rail that snaps").toBeGreaterThan(0);
        for (const classes of scrollers) {
          expect(classes, "scroll padding equal to the gutter").toMatch(/(^|\s)scroll-px-creator-gutter(\s|$)/);
          expect(classes, "and none where the column has no gutter").toMatch(/(^|\s)@prose:scroll-px-0(\s|$)/);
        }
      });
    }
  }
});

// One rule for rows to swipe on a phone (ADR 0094, audit item 12): 12 px between cards in every row, a short two fifths
// of the row at every phone width (no third from 390 px, where the fourth short started just past the screen's edge),
// a gallery's picture four fifths, so the next card always shows. The rows are shared by every Poster template.
describe("one rule for rows to swipe", () => {
  const row = (id: string): BlockOf<"card"> => ({ id, type: "card", visible: true, highlight: false, title: `Folge ${id}`, url: `https://example.com/${id}`, image: { src: "sample:short-1", alt: "" } });
  const shorts = (views: boolean): BlockOf<"shorts"> => ({
    id: views ? "clips" : "clips-plain",
    type: "shorts",
    title: "Clips",
    visible: true,
    highlight: false,
    items: [1, 2, 3, 4].map((n) => ({ title: `Clip ${String(n)}`, url: `https://www.youtube.com/shorts/clip${String(n)}${views ? "" : "x"}`, poster: { src: "sample:short-1", alt: "" }, ...(views ? { views: 80_000 + n } : {}) })),
  });
  const content: Block[] = [gallery, shorts(true), shorts(false), ...["a", "b", "c", "d"].map(row)];
  const markup = (template: (typeof TEMPLATE_IDS)[number], locale: "de" | "ar" | "en") =>
    html(createElement(PosterRenderer, { page: { ...page(locale === "en" ? "de" : locale), blocks: content }, theme: resolveCreatorTheme({ template }, { rtlScript: locale === "ar" }) }), locale);
  /** The class list of every list whose items snap sideways (a row to swipe). */
  const tracks = (html_: string): string[] => [...html_.matchAll(/<(?:ul|ol)[^>]*class="([^"]*)"[^>]*><li[^>]*class="[^"]*\bsnap-start\b/g)].map((match) => match[1] ?? "");

  for (const template of TEMPLATE_IDS) {
    it(`${template}: 12 px between the cards of every row, shorts two fifths, pictures four fifths`, () => {
      const html_ = markup(template, "de");
      const lists = tracks(html_);
      expect(lists.length).toBeGreaterThanOrEqual(3);
      for (const classes of lists) {
        expect(classes.split(" "), classes).toContain("gap-3");
        expect(classes.split(" "), classes).not.toContain("gap-2");
      }
      const shortCards = [...html_.matchAll(/<li class="(grid w-2\/5[^"]*)"/g)].map((match) => match[1] ?? "");
      expect(shortCards).toHaveLength(8);
      for (const classes of shortCards) expect(classes).not.toMatch(/@preview:w-/);
      // The gallery is a row to swipe unless the template lays its pictures out (a grid, rows of equal height).
      const layout = resolveCreatorTheme({ template }).layout.gallery;
      if (layout !== "grid" && layout !== "justified") expect(html_).toContain("aspect-portrait w-4/5 shrink-0 snap-start overflow-hidden rounded-creator-card @prose:w-3/5");
    });
  }

  it("a short's view count is heard once, as words, and a short without one shows none (audit item 9)", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const html_ = markup("atelier", locale);
      const counts = [...html_.matchAll(/<span class="absolute start-2 bottom-2[^"]*">([\s\S]*?)<\/span><\/span>/g)].map((match) => match[1] ?? "");
      // Four counts: the first rail's; the second rail has none.
      expect(counts, locale).toHaveLength(4);
      for (const chip of counts) {
        // The icon and the figure are hidden; the words are read.
        expect(chip).toMatch(/^<svg[^>]*aria-hidden="true"[\s\S]*<\/svg><span aria-hidden="true">[^<]+<\/span><span class="sr-only">[^<]+$/);
      }
    }
    expect(markup("atelier", "en")).toContain('<span class="sr-only">80K views');
  });
});
