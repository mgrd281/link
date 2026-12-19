import { resolveCreatorTheme, TEMPLATE_IDS, type HeroStyle, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { PosterRenderer } from "./renderer";

// Readable at rest (programme D1, ADR 0036): only the hero's picture fades as the hero leaves the screen
// (`poster-hero-fade`, an `exit` range in globals.css). Its words never do: the name (h1), the line about the work,
// the bio, the actions and the profiles keep full contrast wherever a reader stops scrolling (WCAG 1.4.3). So no
// element that fades holds a heading, a paragraph, a link, a button, a list or any text a reader is given.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

const NOW = new Date("2026-11-30T12:00:00Z");
const MESSAGES = { de, ar };
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;

/** Every element (its whole markup) whose opening tag matches `opening`, in the order they open. */
function elements(html: string, opening: RegExp): string[] {
  const found: string[] = [];
  for (const start of html.matchAll(TAG)) {
    if (start[1] || !opening.test(start[0])) continue;
    let depth = 0;
    for (const tag of html.slice(start.index).matchAll(TAG)) {
      const [, closing, name = "", , selfClosing] = tag;
      if (selfClosing || VOID.has(name.toLowerCase())) {
        if (depth === 0) {
          found.push(tag[0]);
          break;
        }
        continue;
      }
      depth += closing ? -1 : 1;
      if (depth === 0) {
        found.push(html.slice(start.index, start.index + tag.index + tag[0].length));
        break;
      }
    }
  }
  return found;
}

/** The text a reader is given inside `markup`: tags and what is hidden from everyone (aria-hidden) taken out. */
function readable(markup: string): string {
  let text = markup;
  for (const hidden of elements(markup, /\saria-hidden="true"/)) text = text.replace(hidden, "");
  return text.replace(TAG, "").replace(/&[a-z]+;|&#\d+;/g, " ").trim();
}

function render(theme: ResolvedCreatorTheme, locale: "de" | "ar", withLogo: boolean): string {
  const found = previewPage("elijahbuchan", locale, NOW);
  if (!found) throw new Error(`no elijahbuchan page in ${locale}`);
  const page = withLogo ? { ...found.page, profile: { ...found.page.profile, logo: { ...found.page.profile.avatar, alt: "" } } } : found.page;
  const element = createElement(PosterRenderer, { page, theme, projectBase: `/${locale}/p/x` });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

const heroOf = (html: string) => html.slice(html.indexOf("<header"), html.indexOf("</header>") + "</header>".length);

describe("the hero's words never fade with its picture", () => {
  const heroes = new Set<HeroStyle>();
  for (const template of TEMPLATE_IDS) {
    for (const locale of ["de", "ar"] as const) {
      it(`${template} (${locale})`, () => {
        const theme = resolveCreatorTheme({ template }, { rtlScript: locale === "ar" });
        heroes.add(theme.layout.hero);
        const hero = heroOf(render(theme, locale, false));
        for (const fading of elements(hero, /class="[^"]*\bposter-hero-fade\b/)) {
          expect(fading, template).not.toMatch(/<(?:h[1-6]|p|a|button|ul|ol|dl)\b/);
          expect(readable(fading), template).toBe("");
        }
      });
    }
  }

  // Every treatment that fades, including the logo over a blurred photo (an owner's logo is the page's h1) and the
  // still behind Studio's name, which no template alone covers with a logo.
  for (const hero of ["logo", "cinema", "portrait", "halo", "frame", "arch", "inset", "duotone", "mono"] as const) {
    it(`the ${hero} treatment, with a logo and without`, () => {
      for (const withLogo of [false, true]) {
        const base = resolveCreatorTheme({ template: "atelier" });
        const theme: ResolvedCreatorTheme = { ...base, layout: { ...base.layout, hero } };
        const html = heroOf(render(theme, "de", withLogo));
        const fading = elements(html, /class="[^"]*\bposter-hero-fade\b/);
        expect(fading.length, `${hero}: something fades`).toBeGreaterThan(0);
        for (const part of fading) {
          expect(part, hero).not.toMatch(/<(?:h[1-6]|p|a|button|ul|ol|dl)\b/);
          expect(readable(part), hero).toBe("");
        }
        // The page's h1 is there, outside every fading element.
        expect(html).toMatch(/<h1\b/);
      }
    });
  }

  it("covers the treatments the templates use", () => {
    expect(heroes.size).toBeGreaterThan(5);
  });
});
