import type { Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ELIJAH_THEME } from "@/features/previews/elijah";
import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { samplePage } from "../shared/sample";
import { PosterRenderer } from "./renderer";
import { portfolioSample, posterSamplePage } from "./sample";

// The first view of a Poster page (ADR 0094, audit items 1, 36 and 31): what the markup promises. The pixels (the first
// action above the fold at five screen sizes, no Share in such a hero) are held by e2e/hero-first-view-app.spec.ts.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-11-30T12:00:00Z");

function render(page: Page, config: CreatorThemeConfig, locale: Locale, overlay?: ReactNode): string {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const element = createElement(PosterRenderer, { page, theme, projectBase: `/${locale}/p/x`, overlay });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

const elijah = (locale: Locale): Page => {
  const found = previewPage("elijahbuchan", locale, NOW);
  if (!found) throw new Error(`no ${locale} page`);
  return found.page;
};

const music = (locale: Locale): Page => {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "sampleContent" });
  const translate = (key: string) => t(key as never);
  return posterSamplePage(samplePage(locale, translate), translate);
};

/** The markup of the page's hero (its <header>). */
const header = (html: string): string => html.slice(html.indexOf("<header"), html.indexOf("</header>"));
/** The page without its compact bar (the bar stands before the column and repeats the bar's link, ADR 0094 item 21). */
const withoutBar = (html: string): string => html.replace(/<section [^>]*class="poster-bar[\s\S]*?<\/section>/, "");

/** Asserts that each needle occurs in `text`, in the order given. */
function inOrder(text: string, needles: readonly string[]): void {
  const at = needles.map((needle) => {
    const index = text.indexOf(needle);
    expect(index, needle).toBeGreaterThan(-1);
    return index;
  });
  expect([...at].sort((a, b) => a - b)).toEqual(at);
}

const ROLE: Record<Locale, string> = { en: "Founder of BUCHAN · Ghent", de: "Gründer von BUCHAN · Gent", ar: "مؤسس BUCHAN · غنت" };
const SHARE: Record<Locale, string> = { en: "Share page", de: "Seite teilen", ar: "شارك الصفحة" };
const CAP = "max-h-[calc(100svh-2*var(--spacing-24))]";

describe("a hero that opens with actions (audit item 1)", () => {
  for (const locale of ["en", "de", "ar"] as const) {
    it(`${locale}: name, role, the line about the work, Shop and the Club, then the profiles and the numbers`, () => {
      const html = render(elijah(locale), ELIJAH_THEME, locale);
      const hero = header(html);
      const page = elijah(locale);
      inOrder(hero, [
        "<h1",
        ROLE[locale],
        page.profile.bio,
        "data-hero-links",
        'href="https://buchan.store/"',
        'href="https://buchan.store/pages/loyalty-program"',
        'data-block="socials"',
        "<dl",
      ]);
      // No Share in a hero that opens with actions (the founder's choice): not on the photo, not under the code.
      // The compact bar carries it once the hero has gone by.
      expect(hero).not.toContain("data-hero-share");
      expect(html.slice(html.indexOf("data-poster-bar"))).toContain(`aria-label="${SHARE[locale]}"`);
      // The hero stands inside <main>, so a landmark jump never skips Shop; its links are not drawn twice (the bar
      // offers Shop once the hero has gone, audit item 21).
      expect(html.indexOf("<main")).toBeLessThan(html.indexOf("<header"));
      expect(withoutBar(html).match(/data-block="shop"/g)).toHaveLength(1);
      expect(html.match(/data-block="shop"/g)).toHaveLength(2);
      // The photo: 4:5, but never taller than the screen less 2 × spacing-24 (svh).
      expect(hero).toContain(`aspect-portrait w-full overflow-hidden mask-b-from-45% mask-b-to-90% @prose:rounded-t-creator-card ${CAP}`);
      // The spacing: the words set their own (name, role 2, line 3, actions 6, profiles 6), the actions 3 apart; from
      // layout.prose without the gutter, as the sections below, so the opening links are the column's width.
      expect(hero).toMatch(/class="relative grid px-creator-gutter justify-items-center -mt-16 w-full gap-0 @prose:px-0"/);
      expect(hero).toMatch(/<p dir="auto" class="[^"]* mt-2 text-small font-semibold tracking-wide text-balance uppercase rtl:tracking-normal rtl:normal-case"/);
      expect(hero).toMatch(/<p dir="auto" class="[^"]* mt-3 max-w-prose text-body-lg/);
      expect(hero).toContain('data-hero-links="true" class="mt-6 grid w-full min-w-0 gap-3 text-start"');
      expect(hero).toContain('class="mt-6 grid w-full min-w-0 justify-items-center gap-3"');
    });
  }

  it("a page whose hero has a contact action opens with it too (the portfolio sample in Atelier)", () => {
    const hero = header(render(portfolioSample("de"), { template: "atelier" }, "de"));
    inOrder(hero, ["<h1", "data-hero-links", "data-hero-actions", "</a>", "<ul", "<dl"]);
    expect(hero).toContain(CAP);
  });

  it("a hero without opening links or a contact action keeps its order (the music sample, his page without Shop and the Club)", () => {
    for (const template of ["nocturne", "daylight", "pulse", "atelier", "mono"] as const) {
      const html = render(music("en"), { template }, "en");
      const hero = header(html);
      expect(hero, template).not.toContain("data-hero-links");
      expect(hero, template).not.toContain(CAP);
      // The hero before <main>, as it always stood.
      expect(html.indexOf("</header>"), template).toBeLessThan(html.indexOf("<main"));
    }
    // His page opened by its rain card instead: the numbers before the sentence, the profiles last, no cap.
    const page = elijah("en");
    const html = render({ ...page, blocks: page.blocks.filter((block) => block.id !== "shop" && block.id !== "club") }, ELIJAH_THEME, "en");
    const hero = header(html);
    expect(hero).not.toContain("data-hero-links");
    expect(hero).not.toContain(CAP);
    inOrder(hero, ["<h1", ROLE.en, "<dl", page.profile.bio, 'data-block="socials"', 'data-hero-share="corner"']);
    expect(html.indexOf("</header>")).toBeLessThan(html.indexOf("<main"));
  });

  it("other heroes keep their own order, even with opening links (Studio, Aura, Signal on Elijah's page)", () => {
    for (const template of ["studio", "aura", "signal", "bloom", "marquee", "folio"] as const) {
      const html = withoutBar(render(elijah("en"), { ...ELIJAH_THEME, template }, "en"));
      expect(html, template).not.toContain("data-hero-links");
      expect(html.indexOf("</header>"), template).toBeLessThan(html.indexOf('href="https://buchan.store/"'));
    }
  });
});

describe("Share in every Poster hero (audit item 36)", () => {
  const TEXT_LED = new Set(["werkbogen", "tiefdruck", "leuchttisch", "grundriss", "logbuch"]);

  for (const template of TEMPLATE_IDS) {
    it(`${template}: ${template === "laufbahn" ? "its own Share (Laufbahn)" : TEXT_LED.has(template) ? "after the action, after a hairline" : "in the photo's top end corner"}`, () => {
      const html = render(music("de"), { template }, "de");
      if (template === "laufbahn") {
        expect(html).not.toContain("data-hero-share");
        return;
      }
      const hero = header(html);
      const shares = hero.match(/data-hero-share="(corner|row)"/g) ?? [];
      expect(shares).toEqual([TEXT_LED.has(template) ? 'data-hero-share="row"' : 'data-hero-share="corner"']);
      // After the h1 in the page's order, reachable and named at load (no hidden state), 44 px on the page's own
      // fill, a hairline, the template's radius.
      expect(hero.indexOf("<h1")).toBeLessThan(hero.indexOf("data-hero-share"));
      const button = /<button[^>]*>/.exec(hero.slice(hero.indexOf("data-hero-share")))?.[0] ?? "";
      expect(button).toContain(`aria-label="${SHARE.de}"`);
      expect(button).toContain("size-touch-target");
      expect(button).toContain("rounded-creator-button border border-creator-line bg-creator-bg");
      expect(button).not.toContain("rounded-full");
    });
  }

  it("stands at the end of the inline axis (the start's mirror on Arabic pages) and below a label over the hero", () => {
    const plain = header(render(music("ar"), { template: "nocturne" }, "ar"));
    expect(plain).toContain('data-hero-share="corner" class="absolute end-creator-gutter top-creator-gutter"');
    // A hero without opening links keeps the corner (his page opened by its rain card, without Shop and the Club).
    const bare = elijah("ar");
    const labelled = header(render({ ...bare, blocks: bare.blocks.filter((block) => block.id !== "shop" && block.id !== "club") }, ELIJAH_THEME, "ar", createElement("aside", { "data-preview-badge": "" }, "Preview")));
    expect(labelled).toContain('data-hero-share="corner" class="absolute end-creator-gutter top-16"');
    expect(labelled).toContain(`aria-label="${SHARE.ar}"`);
  });

  it("the profiles' row stays a row of profiles: no Share inside it", () => {
    const hero = header(render(elijah("en"), ELIJAH_THEME, "en"));
    const socials = hero.slice(hero.indexOf('data-block="socials"'), hero.indexOf("</ul>", hero.indexOf('data-block="socials"')));
    expect(socials).not.toContain(SHARE.en);
  });

  it("the compact bar is a named landmark, in three languages", () => {
    expect(render(music("en"), { template: "nocturne" }, "en")).toContain('<section aria-label="Quick access" data-poster-bar="" class="poster-bar ');
    expect(render(music("de"), { template: "nocturne" }, "de")).toContain('<section aria-label="Schnellzugriff" data-poster-bar="" class="poster-bar ');
    expect(render(music("ar"), { template: "nocturne" }, "ar")).toContain('<section aria-label="وصول سريع" data-poster-bar="" class="poster-bar ');
  });
});

describe("the column's glow and the photo's corners (audit item 31)", () => {
  it("the glow behind the column asks for the smallest picture", () => {
    const html = render(music("en"), { template: "nocturne" }, "en");
    const glow = /<img[^>]*blur-ambient[^>]*>/.exec(html)?.[0] ?? "";
    expect(glow).toContain('sizes="96px"');
  });

  it("the hero photo's top corners take the template's card radius, never a fixed 28 px", () => {
    for (const template of ["nocturne", "studio", "marquee"] as const) {
      const hero = header(render(music("en"), { template }, "en"));
      expect(hero, template).toContain("@prose:rounded-t-creator-card");
      expect(hero, template).not.toContain("rounded-t-xl");
    }
  });
});
