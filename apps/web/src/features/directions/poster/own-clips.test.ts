import type { BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";

// A creator's own clips in a row of shorts (ADR 0094): a short with `motion` loops silently in its place from our own
// /media/motion, with its first frame under it and its words as a link to what it shows. Nothing from elsewhere: no
// YouTube player, no privacy notice card.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

type Locale = "de" | "ar" | "en";
const MESSAGES = { de, en, ar } as const;
const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", children: element }));

const clip = (key: string, title: string): BlockOf<"shorts">["items"][number] => ({
  title,
  url: `https://shop.example/products/${key}`,
  poster: { src: "sample:ex-clip-buchan-rain", alt: `Video: ${title}` },
  motion: { src: `sample:motion-${key}` },
});

const page = (locale: Locale, items: BlockOf<"shorts">["items"]): Page => ({
  profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, verified: false, locale },
  blocks: [{ id: "clips", type: "shorts", visible: true, highlight: false, items }],
});

const render = (locale: Locale, items: BlockOf<"shorts">["items"]) =>
  html(createElement(PosterRenderer, { page: page(locale, items), theme: resolveCreatorTheme({ template: "atelier" }, { rtlScript: locale === "ar" }) }), locale);

/** A canvas page (Atelier with the canvas key and a photo) with a titled section of the given blocks. */
const canvas = (locale: Locale, blocks: Page["blocks"]) =>
  html(
    createElement(PosterRenderer, {
      page: {
        profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, hero: { src: "sample:mila-avatar", alt: "" }, verified: false, locale },
        blocks: [{ id: "prices", type: "header", visible: true, highlight: false, title: "Prices" }, ...blocks],
      },
      theme: resolveCreatorTheme({ template: "atelier", desktop: "canvas" }, { rtlScript: locale === "ar" }),
    }),
    locale,
  );
/** The canvas width classes of a row's clips, one per clip. */
const widths = (markup: string) => [...markup.matchAll(/<li class="[^"]*(@work:w-\[[^\]]+\])[^"]*"><span data-own-clip/gu)].map((match) => match[1]);

describe("a creator's own clips in a row of shorts", () => {
  it("stand on the products' four columns on a canvas page, and three share the canvas in thirds where no products stand in their section", () => {
    const three = [clip("a", "One"), clip("b", "Two"), clip("c", "Three")];
    const row = { id: "clips", type: "shorts" as const, visible: true, highlight: false, items: three };
    const words = { id: "note", type: "text" as const, visible: true, highlight: false, text: "Stock footage." };
    const product = { id: "p", type: "product" as const, visible: true, highlight: false, title: "Jacket", price: 139, currency: "EUR" as const, url: "https://shop.example/p", image: { src: "sample:mila-avatar", alt: "Jacket" } };
    const FOUR = "@work:w-[calc((100%-3*var(--spacing-6))/4)]";
    const THIRDS = "@work:w-[calc((100%-2*var(--spacing-6))/3)]";
    // With words after them and no products: thirds, so no column stands empty at the row's end; sized for a third;
    // never taller than a short window less its bar and the link's line, so a clip and its link stand in one view.
    const alone = canvas("en", [row, words]);
    expect(widths(alone)).toEqual([THIRDS, THIRDS, THIRDS]);
    expect(alone.match(/@work:max-w-\[calc\(\(100svh-var\(--spacing-32\)\)\*var\(--aspect-short\)\)\]/gu)).toHaveLength(3);
    expect(alone).toContain('sizes="(min-width: 1120px) 357px,');
    expect(canvas("ar", [row, words])).toContain(THIRDS);
    // Beside products in the same section, they keep the products' four columns (Elijah's shop).
    expect(widths(canvas("en", [row, product]))).toEqual([FOUR, FOUR, FOUR]);
    // Two or four clips keep the four columns too; on a page without the canvas none of these classes is set.
    expect(widths(canvas("en", [{ ...row, items: three.slice(0, 2) }, words]))).toEqual([FOUR, FOUR]);
    expect(widths(canvas("en", [{ ...row, items: [...three, clip("d", "Four")] }, words]))).toEqual([FOUR, FOUR, FOUR, FOUR]);
    expect(widths(render("en", three))).toEqual([]);
  });

  it("give each clip's button its place in the row for a name, its still for a description, the two-tone ring, the bottom end corner and a finger's reach, whatever the clip's tone", () => {
    const dark = { ...clip("a", "Dark"), poster: { src: "sample:ex-clip-buchan-rain", alt: "Video: Dark", tone: "dark" as const } };
    const light = { ...clip("b", "Light"), poster: { src: "sample:ex-clip-buchan-rain", alt: "Video: Light", tone: "light" as const } };
    for (const [locale, names] of [
      ["en", ["Play video 1", "Play video 2", "Play video 3"]],
      ["de", ["Video 1 abspielen", "Video 2 abspielen", "Video 3 abspielen"]],
      ["ar", ["تشغيل الفيديو 1", "تشغيل الفيديو 2", "تشغيل الفيديو 3"]],
    ] as const) {
      const markup = render(locale, [dark, light, clip("c", "Unmeasured")]);
      const buttons = [...markup.matchAll(/<button type="button" aria-label="([^"]*)" aria-describedby="([^"]*)" class="([^"]*)"/gu)].map((match) => ({ name: match[1], describedBy: match[2], classes: match[3] ?? "" }));
      expect(buttons.map((button) => button.name), locale).toEqual(names);
      for (const [index, button] of buttons.entries()) {
        // Described by its still, which carries what the clip shows.
        expect(button.describedBy, locale).toBe(`clips-clip-${String(index + 1)}`);
        expect(markup, locale).toMatch(new RegExp(`<img [^>]*id="${button.describedBy}"[^>]*>|<img [^>]*alt="Video: [^"]*"[^>]*id="${button.describedBy}"`, "u"));
        // A clip's colours change under its button as it plays: white outside, ink inside, on every clip.
        expect(button.classes, locale).toContain("focus-visible:focus-ring-duo");
        expect(button.classes, locale).not.toMatch(/focus-ring(?:-inverse)?(?:\s|$)/u);
        // Beside the clip's link, so a clip's two stops stand together; a 32 px disc that takes a finger at 46 px.
        expect(button.classes.split(" "), locale).toEqual(expect.arrayContaining(["absolute", "end-3", "bottom-3", "size-control-sm", "before:absolute", "before:inset-0", "pointer-coarse:before:-inset-2"]));
        expect(button.classes, locale).not.toContain("top-3");
      }
    }
  });

  it("show each link's words whole, and keep 4 px for the cards' focus rings wherever the row stands in the column, its end on the column's edge", () => {
    const column = render("en", [clip("a", "A long name that runs on over three lines in a narrow column"), clip("b", "Two")]);
    const desk = canvas("en", [{ id: "clips", type: "shorts", visible: true, highlight: false, items: [clip("a", "One"), clip("b", "Two"), clip("c", "Three")] }]);
    for (const markup of [column, desk]) {
      const links = [...markup.matchAll(/<a href="https:\/\/shop\.example\/products\/[a-z]+" dir="auto" class="([^"]*)"/gu)].map((match) => match[1] ?? "");
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) expect(link).not.toMatch(/line-clamp/u);
      const track = (/<ul [^>]*class="([^"]*)"[^>]*><li[^>]*><span data-own-clip/u.exec(markup)?.[1] ?? "").split(" ");
      // From layout.prose: 4 px above the cards and before the first (the list reaches 4 px out on its start side)...
      expect(track).toEqual(expect.arrayContaining(["@prose:-ms-1", "@prose:-mt-1", "@prose:scroll-px-1", "@prose:ps-1", "@prose:pt-1"]));
      // ...and after the last one as its margin, which the scroll reaches: the list's end stays on the column's edge, so
      // the card the row cuts ends there (on the column it ran 4 px past the column's words at 1440, ADR 0094).
      for (const name of ["@prose:-mx-1", "@prose:-me-1", "@prose:px-1", "@prose:pe-1"]) expect(track, name).not.toContain(name);
      const cards = [...markup.matchAll(/<li class="([^"]*)"><span data-own-clip/gu)].map((match) => (match[1] ?? "").split(" "));
      expect(cards.length).toBeGreaterThan(1);
      for (const card of cards) expect(card).toContain("@prose:last:me-1");
    }
    // On the canvas from layout.work, where the cards stand whole, the 4 px stand at both ends of the list instead: a
    // margin after the last card would make a full row scroll by 4 px. A page on the column has no such class.
    const track = (html: string) => (/<ul [^>]*class="([^"]*)"[^>]*><li[^>]*><span data-own-clip/u.exec(html)?.[1] ?? "").split(" ");
    expect(track(desk)).toEqual(expect.arrayContaining(["@work:-me-1", "@work:pe-1"]));
    expect(desk.match(/<li class="[^"]*@work:last:me-0[^"]*"><span data-own-clip/gu)).toHaveLength(3);
    expect(track(column).filter((name) => name.startsWith("@work:"))).toEqual([]);
    expect(column).not.toContain("@work:last:me-0");
  });

  it("loop from /media/motion over their first frame, each with a link to what it shows", () => {
    const markup = render("en", [clip("buchan-rain", "Pink Rain Jacket in the rain"), clip("buchan-puffer", "Brown Puffer in the rain")]);
    expect(markup.match(/data-own-clip/g)).toHaveLength(2);
    expect(markup).toContain('src="/media/motion/buchan-rain.mp4"');
    expect(markup).toContain('src="/media/motion/buchan-puffer.mp4"');
    // Silent, looped, hidden from assistive tech (the first frame carries the description), loaded only when it plays.
    expect(markup).toMatch(/<video[^>]*aria-hidden="true"[^>]*muted=""[^>]*loop=""[^>]*playsInline=""[^>]*preload="none"/);
    expect(markup).toContain('alt="Video: Pink Rain Jacket in the rain"');
    // The words lead to the product, in the link colour, with no player in between.
    expect(markup).toMatch(/<a href="https:\/\/shop\.example\/products\/buchan-rain" dir="auto" class="[^"]*text-creator-accent-text[^"]*hover:text-creator-fg/);
    expect(markup).not.toContain("youtube");
    expect(markup).not.toContain("data-player");
    // A row of clips is named for what it holds.
    expect(markup).toContain('aria-label="Clips, scrollable row"');
  });

  it("names the row in three languages, and keeps shorts for a row that mixes in a platform's short", () => {
    expect(render("de", [clip("a", "Eins")])).toContain('aria-label="Clips, scrollbare Reihe"');
    expect(render("ar", [clip("a", "واحد")])).toContain('aria-label="مقاطع، صف قابل للتمرير"');
    const mixed = render("en", [clip("a", "Own"), { title: "Short", url: "https://www.youtube.com/shorts/abc", poster: { src: "sample:short-1", alt: "" } }]);
    expect(mixed).toContain('aria-label="Shorts, scrollable row"');
    expect(mixed.match(/data-own-clip/g)).toHaveLength(1);
  });
});
