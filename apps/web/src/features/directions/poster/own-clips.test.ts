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
    // With words after them and no products: thirds, so no column stands empty at the row's end; sized for a third.
    const alone = canvas("en", [row, words]);
    expect(widths(alone)).toEqual([THIRDS, THIRDS, THIRDS]);
    expect(alone).toContain('sizes="(min-width: 1120px) 357px,');
    expect(canvas("ar", [row, words])).toContain(THIRDS);
    // Beside products in the same section, they keep the products' four columns (Elijah's shop).
    expect(widths(canvas("en", [row, product]))).toEqual([FOUR, FOUR, FOUR]);
    // Two or four clips keep the four columns too; on a page without the canvas none of these classes is set.
    expect(widths(canvas("en", [{ ...row, items: three.slice(0, 2) }, words]))).toEqual([FOUR, FOUR]);
    expect(widths(canvas("en", [{ ...row, items: [...three, clip("d", "Four")] }, words]))).toEqual([FOUR, FOUR, FOUR, FOUR]);
    expect(widths(render("en", three))).toEqual([]);
  });

  it("give a dark clip's button the white focus ring, a light clip's the page's", () => {
    const dark = { ...clip("a", "Dark"), poster: { src: "sample:ex-clip-buchan-rain", alt: "Video: Dark", tone: "dark" as const } };
    const light = { ...clip("b", "Light"), poster: { src: "sample:ex-clip-buchan-rain", alt: "Video: Light", tone: "light" as const } };
    const buttons = [...render("en", [dark, light, clip("c", "Unmeasured")]).matchAll(/<button type="button" aria-label="Play the moving picture" class="([^"]*)"/gu)].map((match) => match[1]);
    expect(buttons).toHaveLength(3);
    // The same 32 px disc on every clip; only the ring's colour follows the clip's measured tone.
    for (const button of buttons) expect(button).toContain("size-control-sm");
    expect(buttons[0]).toContain("focus-visible:focus-ring-inverse");
    for (const button of buttons.slice(1)) expect(button).toMatch(/focus-visible:focus-ring(?!-inverse)/u);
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
