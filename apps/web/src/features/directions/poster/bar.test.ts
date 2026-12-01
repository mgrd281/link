import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ELIJAH_THEME } from "@/features/previews/elijah";
import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";

// The compact bar (ADR 0094, audit item 21), rendered to HTML in Node: solid, across the window, the avatar and name one
// button back to the top, then the link the profile names (`barAction`) in its own short words, else the contact
// action, then Share. Its showing (an IntersectionObserver, no scroll-driven animation) and the focus it keeps clear are
// held by e2e/compact-bar-app.spec.ts and e2e/focus-not-obscured-app.spec.ts.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-12-01T12:00:00Z");

function render(page: Page, config: CreatorThemeConfig, locale: Locale, preview = false): string {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const element = createElement(PosterRenderer, { page, theme, projectBase: `/${locale}/p/x`, preview });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

const elijah = (locale: Locale): Page => {
  const found = previewPage("elijahbuchan", locale, NOW);
  if (!found) throw new Error(`no ${locale} page`);
  return found.page;
};

/** The bar's markup (its <section>), or "" when the page has none. */
const barOf = (html: string): string => /<section [^>]*class="poster-bar[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
/** The bar's action (its <a data-bar-action>), or "". */
const actionOf = (html: string): string => /<a [^>]*data-bar-action[\s\S]*?<\/a>/.exec(barOf(html))?.[0] ?? "";
const words = (fragment: string): string => fragment.replace(/<[^>]+>/g, "");

const base = { visible: true, highlight: false } as const;
const avatar = { src: "sample:mila-avatar", alt: "Ronja Feldkamp" };
const profile = (extra: Partial<Page["profile"]> = {}): Page["profile"] => ({ username: "ronja", displayName: "Ronja Feldkamp", bio: "Porträt und Reportage.", avatar, verified: false, locale: "de", ...extra });
const link = (id: string, extra: Partial<BlockOf<"link">> = {}): BlockOf<"link"> => ({ ...base, id, type: "link", title: `Zu ${id}`, url: `https://example.com/${id}`, ...extra });
const contact: BlockOf<"contact"> = { ...base, id: "contact", type: "contact", title: "Ein Projekt im Kopf?", primary: { label: "Shooting anfragen", url: "mailto:ronja@example.com", icon: "mail" } };

const SHOWN: Record<Locale, string> = { en: "Shop", de: "Shop", ar: "تسوّق" };
const NAMED: Record<Locale, string> = { en: "Shop BUCHAN", de: "Zum BUCHAN-Shop", ar: "تسوّق من BUCHAN" };
const TOP: Record<Locale, string> = { en: "Elijah Buchan, back to top", de: "Elijah Buchan, nach oben", ar: "Elijah Buchan، إلى الأعلى" };

describe("the compact bar on Elijah Buchan's page (audit item 21)", () => {
  for (const locale of ["en", "de", "ar"] as const) {
    it(`${locale}: offers Shop in its own short words, named by its title, in the accent, 32 px with a 44 px target`, () => {
      const action = actionOf(render(elijah(locale), ELIJAH_THEME, locale));
      expect(action).toContain('href="https://buchan.store/"');
      expect(action).toContain('data-block="shop"');
      expect(action).toContain(`aria-label="${NAMED[locale]}"`);
      expect(words(action)).toBe(SHOWN[locale]);
      // The name holds the words shown (WCAG 2.5.3).
      expect(NAMED[locale].toLowerCase()).toContain(SHOWN[locale].toLowerCase());
      expect(action).toContain("h-control-sm");
      expect(action).toContain("bg-creator-accent");
      expect(action).toContain("text-creator-accent-fg");
      expect(action).toContain("rounded-creator-button");
      // A 2 × 8 px extension inside the bar's 56: 48 px to a finger.
      expect(action).toContain("before:absolute before:inset-x-0 before:-inset-y-2");
      // Narrower than 360 px its icon takes the words' place.
      expect(action).toMatch(/<svg [^>]*class="[^"]*@phone:hidden"/);
      expect(action).toMatch(/<span dir="auto" class="truncate @max-phone:sr-only">/);
      // Steps aside while Shop itself is on screen (the island sets data-twin).
      expect(action).toContain("data-twin:hidden");
    });

    it(`${locale}: the avatar and the name are one button back to the top, named by the words it shows`, () => {
      const bar = barOf(render(elijah(locale), ELIJAH_THEME, locale));
      const top = /<button type="button" aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/button>/.exec(bar);
      expect(top?.[1]).toBe(TOP[locale]);
      expect(top?.[2]).toContain("<img");
      expect(words(top?.[2] ?? "")).toBe("Elijah Buchan");
      expect(top?.[1]?.startsWith("Elijah Buchan")).toBe(true);
      expect(top?.[0]).toContain("min-h-touch-target");
    });
  }

  it("stands before the column, across the window, its row in the canvas from layout.work", () => {
    const html = render(elijah("en"), { ...ELIJAH_THEME, desktop: "canvas" }, "en");
    const bar = barOf(html);
    expect(html.indexOf(bar)).toBeLessThan(html.indexOf("relative mx-auto max-w-creator @prose:pt-10"));
    expect(bar).toContain('<div class="mx-auto flex h-control-xl max-w-creator items-center gap-3 ps-creator-gutter pe-2 @work:box-content @work:max-w-work @work:px-creator-gutter">');
    // On his column page (no canvas) the row keeps to the column at every width.
    expect(barOf(render(elijah("en"), ELIJAH_THEME, "en"))).toContain('<div class="mx-auto flex h-control-xl max-w-creator items-center gap-3 ps-creator-gutter pe-2">');
  });

  it("a page in the window marks its bar for the scroll padding; the dashboard's preview does not", () => {
    expect(barOf(render(elijah("en"), ELIJAH_THEME, "en"))).toContain("data-poster-bar");
    expect(barOf(render(elijah("en"), ELIJAH_THEME, "en", true))).not.toContain("data-poster-bar");
  });
});

describe("the compact bar on every Poster page", () => {
  const blocks: Block[] = [link("a"), contact];

  for (const template of TEMPLATE_IDS.filter((id) => id !== "laufbahn")) {
    it(`${template}: solid in the page's own colour with a hairline, no blur, no shadow, no underline`, () => {
      const bar = barOf(render({ profile: profile(), blocks }, { template }, "de"));
      expect(bar, template).toContain('class="poster-bar pointer-events-auto relative border-b border-creator-line bg-creator-bg"');
      expect(bar, template).not.toMatch(/bg-creator-glass|backdrop-blur|shadow|underline|decoration-/);
      expect(bar, template).toContain('aria-label="Ronja Feldkamp, nach oben"');
    });
  }

  it("Laufbahn keeps its own bar", () => {
    const html = render({ profile: profile(), blocks }, { template: "laufbahn" }, "de");
    expect(html).not.toContain("data-poster-bar");
    expect(html).toContain("lb-bar");
  });
});

describe("what the bar offers", () => {
  it("the link the profile names wins over the contact action, and shows its title without short words", () => {
    const action = actionOf(render({ profile: profile({ barAction: "tickets" }), blocks: [link("tickets"), contact] }, { template: "nocturne" }, "de"));
    expect(action).toContain('data-block="tickets"');
    expect(action).toContain('aria-label="Zu tickets"');
    expect(words(action)).toBe("Zu tickets");
  });

  it("short words that the title does not hold come first in its name (WCAG 2.5.3)", () => {
    const action = actionOf(render({ profile: profile({ barAction: "tickets" }), blocks: [link("tickets", { title: "Tour 2027", barLabel: "Tickets" })] }, { template: "nocturne" }, "de"));
    expect(words(action)).toBe("Tickets");
    expect(action).toContain('aria-label="Tickets · Tour 2027"');
  });

  it("without barAction the contact action, as before; a highlighted link is never promoted", () => {
    const withContact = actionOf(render({ profile: profile(), blocks: [link("shop", { highlight: true }), contact] }, { template: "nocturne" }, "de"));
    expect(withContact).toContain('href="mailto:ronja@example.com"');
    expect(withContact).toContain("min-h-touch-target");
    expect(actionOf(render({ profile: profile(), blocks: [link("shop", { highlight: true })] }, { template: "nocturne" }, "de"))).toBe("");
  });

  it("a barAction that names no active link falls back to the contact action, or to nothing", () => {
    for (const blocks of [[link("shop", { visible: false }), contact], [contact]] as Block[][]) {
      expect(actionOf(render({ profile: profile({ barAction: "shop" }), blocks }, { template: "nocturne" }, "de"))).toContain('href="mailto:ronja@example.com"');
    }
    expect(actionOf(render({ profile: profile({ barAction: "shop" }), blocks: [link("shop", { affiliate: true })] }, { template: "nocturne" }, "de"))).toBe("");
  });
});
