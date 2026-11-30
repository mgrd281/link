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

function markup(locale: Locale, config: CreatorThemeConfig): string {
  const found = previewPage("elijahbuchan", locale, NOW);
  if (!found) throw new Error(`no ${locale} page`);
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const element: ReactNode = createElement(PosterRenderer, { page: found.page, theme, projectBase: `/${locale}/p/elijahbuchan` });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

const CLUB: Record<Locale, string> = { en: "Join the Members Club", de: "Members Club beitreten", ar: "انضم إلى نادي الأعضاء" };
const BESTSELLERS: Record<Locale, string> = { en: "Bestsellers", de: "Bestseller", ar: "الأكثر مبيعاً" };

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
      const at = (needle: string) => {
        const index = html.indexOf(needle);
        expect(index, needle).toBeGreaterThan(-1);
        return index;
      };
      // The name, Shop and the Club stand in the hero's grid, before the sections.
      const order = [at("<main"), at("data-desk-hero"), at("<h1"), at('href="https://buchan.store/"'), at(CLUB[locale]), at("data-desk-body"), at(BESTSELLERS[locale])];
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      // The hero: a subgrid of twelve columns, the photo in the last six; the ambient blur gives way.
      expect(html).toContain("@work:grid-rows-subgrid");
      expect(html).toContain("@work:col-span-6 @work:col-start-7");
      expect(html).toContain("@prose:block @work:hidden");
      // Sections under a hairline, numbered from layout.work.
      expect(html).toContain("@work:border-t @work:border-creator-line");
      expect(html).toMatch(/@work:inline">01<\/span>/);
      // Media across the canvas: four products, the lookbook's bento, six shorts whole (no buttons), the video feature.
      expect(html).toContain("@work:grid-cols-4");
      expect(html).toContain("@work:row-span-2");
      expect(html).toContain("@work:w-[calc((100%-5*var(--spacing-2))/6)]");
      expect(html).not.toContain("data-rail-buttons");
      expect(html).toContain("@work:col-span-8");
      expect(html).toMatch(/sizes="\(min-width: 1120px\) 262px, /);
      expect(html).toMatch(/sizes="\(min-width: 1120px\) 548px, /);
    });
  }

  it("without the key the page is the column, as on every other page", () => {
    const html = markup("en", ELIJAH_THEME);
    expect(html).not.toContain("data-desktop");
    expect(html).not.toContain("data-desk-hero");
    expect(html).not.toContain("@work:grid-rows-subgrid");
    expect(html).not.toContain("@work:hidden");
    expect(html.indexOf("</header>")).toBeLessThan(html.indexOf('href="https://buchan.store/"'));
  });
});
