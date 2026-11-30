import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

// The split desktop layout (ADR 0093) on its pilot, Elijah Buchan's page: what the markup promises.
// The pixels are held by e2e/split-desktop.spec.ts; every other page's markup by markup-golden.test.ts.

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

describe("split desktop on Elijah Buchan's page", () => {
  const theme = PREVIEWS.elijahbuchan?.theme ?? {};

  it("is the pilot: the registry asks for it, the gallery's look does not", () => {
    expect(theme.desktop).toBe("split");
    expect(ELIJAH_THEME.desktop).toBeUndefined();
  });

  for (const locale of ["en", "de", "ar"] as const) {
    it(`${locale}: the profile, its links and the sections, in reading order inside one main`, () => {
      const html = markup(locale, theme);
      expect(html).toContain('data-desktop="split"');
      expect(html.match(/<main/g)).toHaveLength(1);
      const at = (needle: string) => {
        const index = html.indexOf(needle);
        expect(index, needle).toBeGreaterThan(-1);
        return index;
      };
      // The name, Shop and the Club stand in the pinned profile, before the sections.
      const order = [at("<main"), at("data-split-profile"), at("<h1"), at('href="https://buchan.store/"'), at(CLUB[locale]), at("data-split-content"), at(BESTSELLERS[locale])];
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      // The privacy bar's band is kept free from the first paint (the page has players).
      expect(html).toMatch(/<div[^>]*data-split-profile="true"[^>]*data-notice=""/);
      // The ambient blur and the compact bar give way from layout.work.
      expect(html).toContain("@prose:block @work:hidden");
      // Shorts: four and a peek with buttons; the lookbook: a bento; products sized for the column.
      expect(html).toContain("data-rail-group");
      expect(html).toContain("data-rail-track");
      expect(html).toContain("@work:grid-cols-4");
      expect(html).toContain("@work:row-span-2");
      expect(html).toMatch(/sizes="\(min-width: 1120px\) 314px, /);
    });
  }

  it("without the key the page is the column, as on every other page", () => {
    const html = markup("en", ELIJAH_THEME);
    expect(html).not.toContain("data-desktop");
    expect(html).not.toContain("poster-profile");
    expect(html).not.toContain("@work:hidden");
    expect(html.indexOf("</header>")).toBeLessThan(html.indexOf('href="https://buchan.store/"'));
  });

  it("never uses the @profile: container variant the profile token also creates (it would fire at 400 px)", () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.(tsx?|css)$/.test(name) && !name.endsWith("split.test.ts") && readFileSync(file, "utf8").includes("@profile:")) offenders.push(file);
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
