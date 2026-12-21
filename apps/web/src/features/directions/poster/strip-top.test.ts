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

// The browser's top area over a portrait photo (ADR 0094, "The browser's top over a portrait photo"): Safari 26 may
// tint its bars from the box painted at the page's top edge or from a sticky box there, even one that is away. So
// below layout.prose the photo's frame paints the colour along the photo's top edge (`hero.top`) itself, behind the
// photo, and so does the compact bar while it is away. Only for the portrait hero, only with `hero.top`.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-11-30T12:00:00Z");
const STRIP = "max-sm:bg-(color:--hero-top)";
// Over the colour, the page's own from a tenth of the way down: before the photo is there, only a short fade shows.
const FADE = "max-sm:bg-linear-to-b max-sm:from-transparent max-sm:to-creator-bg max-sm:to-10%";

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

/** The opening tag of the compact bar (the section that sticks at the page's top edge). */
const bar = (html: string): string => {
  const at = html.indexOf('class="poster-bar');
  return at < 0 ? "" : html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
};
const BAR_TOP = "max-sm:not-data-bar-shown:not-focus-within:bg-(color:--hero-top)";

const withoutTop = (page: Page): Page => {
  const { top: _top, ...hero } = page.profile.hero ?? page.profile.avatar;
  return { ...page, profile: { ...page.profile, hero } };
};

describe("the portrait photo's frame paints its top colour below layout.prose", () => {
  // Chili Massage's photo fades only in its last band (hero.fade "short"), Elijah Buchan's from 45 %.
  for (const [slug, config, top, mask] of [
    ["chilimassage", CHILI_THEME, "#EFE8E2", "mask-b-from-80% mask-b-to-[calc(100%-var(--spacing-6))]"],
    ["elijahbuchan", ELIJAH_THEME, "#21231F", "mask-b-from-45% mask-b-to-90%"],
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
        expect(tag).toContain(FADE);
        expect(tag).toContain(`style="--hero-top:${top}"`);
        // Only below layout.prose: from there the photo stands in the column on the page's own ground.
        expect(tag).not.toMatch(/(?<![\w:-])bg-(\(color:--hero-top\)|linear-to-b)/);
        // The frame stays masked into the page, so its colour fades with the photo that covers it.
        expect(tag).toContain(mask);
      });

      it(`${slug} (${locale}): the compact bar, sticky at the top edge, paints hero.top while it is away on a phone`, () => {
        const tag = bar(render(preview(slug, locale), config, locale));
        // Its own colour when shown (the page's), the photo's top colour while away (hidden), only below layout.prose.
        expect(tag).toContain("bg-creator-bg");
        expect(tag).toContain(BAR_TOP);
        expect(tag).toContain(`style="--hero-top:${top}"`);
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
    const html = render(withoutTop(preview("chilimassage", "de")), CHILI_THEME, "de");
    expect(frame(html)).toContain("poster-hero-fade");
    expect(frame(html)).not.toContain("--hero-top");
    // The bar keeps the page's own colour, shown or away: a missing custom property would make it transparent.
    expect(bar(html)).toContain("bg-creator-bg");
    expect(bar(html)).not.toContain("--hero-top");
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
