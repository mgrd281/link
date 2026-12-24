import type { Block, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS, type HeroStyle, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { PosterRenderer } from "./renderer";

// A hero photo's fade into the page. By default the portrait fades from 45 % of its height and the name overlaps the
// fade by spacing-16. A photo whose lower part matters (his crossed arms) asks for the short fade: it fades only in its
// last spacing-6 band, the name overlaps by spacing-6, and a hero that opens with actions caps the photo at the screen
// less 3 × spacing-24 (one more than the long fade's 2), so the name, the sentence and the booking fit the first view
// (chili-page-app.spec reads it from 320 × 568 to 1024 × 768). On a canvas page the photo beside the words never fades
// as the hero leaves (`poster-hero-hold`).
//
// And readable at rest (programme D1, ADR 0036): only the hero's picture fades as the hero leaves the screen
// (`poster-hero-fade`, an `exit` range in styles/poster.css). Its words never do: the name (h1), the line about the work,
// the bio, the actions and the profiles keep full contrast wherever a reader stops scrolling (WCAG 1.4.3). So no
// element that fades holds a heading, a paragraph, a link, a button, a list or any text a reader is given, with the
// long fade or the short one.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

const NOW = new Date("2026-12-21T12:00:00Z");
const link = (id: string): Block => ({ id, type: "link", visible: true, highlight: id === "booking", title: id, url: `https://example.com/${id}` });

const render = (fade: "short" | undefined, desktop?: "canvas"): string => {
  const page: Page = {
    profile: {
      username: "chilimassage",
      displayName: "Chili Massage",
      bio: "Ein Satz.",
      avatar: { src: "sample:pv-chili-avatar", alt: "" },
      hero: { src: "sample:pv-chili-portrait", alt: "Vitalii", w: 960, h: 1200, ...(fade ? { fade } : {}) },
      verified: false,
      locale: "de",
    },
    blocks: [link("booking"), link("call")],
  };
  const theme = resolveCreatorTheme({ template: "atelier", ...(desktop ? { desktop } : {}) });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", now: NOW, children: createElement(PosterRenderer, { page, theme, now: NOW }) }));
};

/** The classes of the photo's frame (the element around the hero's picture) and of the words under it. */
const frame = (markup: string): string[] => {
  const at = markup.indexOf('alt="Vitalii"');
  const open = markup.lastIndexOf('<div class="poster-hero-fade relative aspect-portrait', at);
  return (/class="([^"]*)"/.exec(markup.slice(open))?.[1] ?? "").split(" ");
};
const words = (markup: string): string[] => {
  const at = markup.indexOf("<h1");
  const open = markup.lastIndexOf('<div class="relative grid', at);
  return (/class="([^"]*)"/.exec(markup.slice(open))?.[1] ?? "").split(" ");
};

describe("the hero photo's fade", () => {
  it("is long by default, and the name overlaps it", () => {
    const markup = render(undefined);
    expect(frame(markup)).toEqual(expect.arrayContaining(["mask-b-from-45%", "mask-b-to-90%", "max-h-[calc(100svh-2*var(--spacing-24))]"]));
    expect(words(markup)).toContain("-mt-16");
  });

  it("is short when the photo asks for it: only its last band fades, and the photo leaves room for the name", () => {
    const markup = render("short");
    const classes = frame(markup);
    expect(classes).toEqual(expect.arrayContaining(["mask-b-from-80%", "mask-b-to-[calc(100%-var(--spacing-6))]", "max-h-[calc(100svh-3*var(--spacing-24))]"]));
    expect(classes).not.toContain("mask-b-from-45%");
    expect(classes).not.toContain("max-h-[calc(100svh-2*var(--spacing-24))]");
    expect(words(markup)).toContain("-mt-6");
    expect(words(markup)).not.toContain("-mt-16");
  });

  it("never fades the photo beside the words on a canvas page, short or long", () => {
    for (const fade of ["short", undefined] as const) {
      const classes = frame(render(fade, "canvas"));
      expect(classes, String(fade)).toEqual(expect.arrayContaining(["poster-hero-hold", "@work:mask-none"]));
    }
    expect(frame(render("short"))).not.toContain("poster-hero-hold");
  });
});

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

/** Elijah Buchan's page in a theme, with a logo or without, its photo with the long fade or the short one. */
function renderPage(theme: ResolvedCreatorTheme, locale: "de" | "ar", withLogo: boolean, fade?: "short"): string {
  const found = previewPage("elijahbuchan", locale, NOW);
  if (!found) throw new Error(`no elijahbuchan page in ${locale}`);
  const { profile } = found.page;
  const photo = profile.hero ?? profile.avatar;
  const page = {
    ...found.page,
    profile: { ...profile, ...(withLogo ? { logo: { ...profile.avatar, alt: "" } } : {}), ...(fade ? { hero: { ...photo, fade } } : {}) },
  };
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
        const hero = heroOf(renderPage(theme, locale, false));
        for (const fading of elements(hero, /class="[^"]*\bposter-hero-fade\b/)) {
          expect(fading, template).not.toMatch(/<(?:h[1-6]|p|a|button|ul|ol|dl)\b/);
          expect(readable(fading), template).toBe("");
        }
      });
    }
  }

  // Every treatment that fades, including the logo over a blurred photo (an owner's logo is the page's h1) and the
  // still behind Studio's name, which no template alone covers with a logo; each with the long fade and the short one.
  for (const hero of ["logo", "cinema", "portrait", "halo", "frame", "arch", "inset", "duotone", "mono"] as const) {
    for (const fade of [undefined, "short"] as const) {
      it(`the ${hero} treatment, with a logo and without, ${fade ?? "long"} fade`, () => {
        for (const withLogo of [false, true]) {
          const base = resolveCreatorTheme({ template: "atelier" });
          const theme: ResolvedCreatorTheme = { ...base, layout: { ...base.layout, hero } };
          const html = heroOf(renderPage(theme, "de", withLogo, fade));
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
  }

  it("covers the treatments the templates use", () => {
    expect(heroes.size).toBeGreaterThan(5);
  });
});
