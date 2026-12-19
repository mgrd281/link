import type { Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { CHILI_THEME } from "@/features/previews/chili";
import { ELIJAH_THEME } from "@/features/previews/elijah";
import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { phoneTop, rootBackground } from "./browser-top";
import { PosterRenderer } from "./renderer";

// The browser's top area over a portrait photo (ADR 0094, "The browser's top over a portrait photo"): Safari 26 tints
// its bars from the box at the page's top edge, so below layout.prose the photo's frame paints the colour along the
// photo's top edge (`hero.top`) itself, behind the photo. Only for the portrait hero, only with `hero.top`.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-11-30T12:00:00Z");
const STRIP = "max-sm:bg-(--hero-top)";

function render(page: Page, config: CreatorThemeConfig, locale: Locale): string {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const element = createElement(PosterRenderer, { page, theme, projectBase: `/${locale}/p/x` });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

const preview = (slug: string, locale: Locale): Page => {
  const found = previewPage(slug, locale, NOW);
  if (!found) throw new Error(`no ${slug} page in ${locale}`);
  return found.page;
};

/** The opening tag of the hero's photo frame (the first element in the <header> that fades into the page). */
const frame = (html: string): string => {
  const hero = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  const at = hero.indexOf('class="poster-hero-fade');
  return at < 0 ? "" : hero.slice(hero.lastIndexOf("<", at), hero.indexOf(">", at) + 1);
};

const withoutTop = (page: Page): Page => {
  const { top: _top, ...hero } = page.profile.hero ?? page.profile.avatar;
  return { ...page, profile: { ...page.profile, hero } };
};

describe("the portrait photo's frame paints its top colour below layout.prose", () => {
  for (const [slug, config, top] of [
    ["chilimassage", CHILI_THEME, "#EFE8E2"],
    ["elijahbuchan", ELIJAH_THEME, "#21231F"],
  ] as const) {
    for (const locale of ["de", "en", "ar"] as const) {
      it(`${slug} (${locale}): the frame at the top edge carries hero.top, as html, body and theme-color do`, () => {
        const page = preview(slug, locale);
        const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
        expect(theme.layout.hero).toBe("portrait");
        expect(page.profile.hero?.top).toBe(top);
        expect(phoneTop(page.profile, theme)).toBe(top);
        expect(rootBackground(page.profile, theme)).toContain(`{html,body{background-color:${top}}}`);

        const tag = frame(render(page, config, locale));
        expect(tag).toContain(STRIP);
        expect(tag).toContain(`style="--hero-top:${top}"`);
        // Only below layout.prose: from there the photo stands in the column on the page's own ground.
        expect(tag).not.toMatch(/(?<![\w:-])bg-\(--hero-top\)/);
        // The frame stays masked into the page, so its colour fades with the photo that covers it.
        expect(tag).toContain("mask-b-from-45% mask-b-to-90%");
      });
    }
  }

  it("keeps the colour with a moving picture over the photo (profile.motion)", () => {
    const page = preview("elijahbuchan", "de");
    const moving: Page = { ...page, profile: { ...page.profile, motion: { src: "sample:motion-buchan-rain" } } };
    const html = render(moving, ELIJAH_THEME, "de");
    expect(frame(html)).toContain(STRIP);
    expect(html.slice(html.indexOf("<header"), html.indexOf("</header>"))).toContain("<video");
  });

  it("paints nothing without hero.top", () => {
    const tag = frame(render(withoutTop(preview("chilimassage", "de")), CHILI_THEME, "de"));
    expect(tag).toContain("poster-hero-fade");
    expect(tag).not.toContain("--hero-top");
  });

  it("paints nothing for the other heroes, the toned ones included (mono, duotone)", () => {
    const page = preview("elijahbuchan", "de");
    const others = TEMPLATE_IDS.filter((id) => ["mono", "duotone"].includes(resolveCreatorTheme({ template: id }).layout.hero));
    expect(others.length).toBeGreaterThan(0);
    for (const template of others) {
      const html = render(page, { ...ELIJAH_THEME, template }, "de");
      expect(html, template).not.toContain("--hero-top");
    }
  });
});
