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

describe("a creator's own clips in a row of shorts", () => {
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
