import type { BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { previewPage, PREVIEWS } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { GalleryRenderer } from "../gallery/renderer";
import { MosaicRenderer } from "../mosaic/renderer";
import { PosterRenderer } from "../poster/renderer";
import { StageRenderer } from "../stage/renderer";

// An image block's moving picture (ADR 0024): the profile's hero clip, in a block. Every direction that draws an image
// block plays it over the picture (its first frame, which keeps the description), silent and looped, with a button that
// pauses it. A picture with an address stays one link: the clip inside it, the button after it (no button in a link).

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar } as const;
const NOW = new Date("2026-11-30T12:00:00Z");
const PLAY: Record<Locale, string> = { de: "Bewegtes Bild abspielen", en: "Play the moving picture", ar: "تشغيل الصورة المتحركة" };
const ALT = "Video: warm stones on a massage table";

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));

const film = (patch: Partial<BlockOf<"image">> = {}): BlockOf<"image"> => ({
  id: "film",
  type: "image",
  visible: true,
  highlight: false,
  image: { src: "sample:ex-motion-lina", alt: ALT, w: 720, h: 900 },
  motion: { src: "sample:motion-lina" },
  ...patch,
});

const page = (locale: Locale, blocks: Page["blocks"]): Page => ({
  profile: { username: "chili", displayName: "Chili Massage", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, verified: false, locale },
  blocks,
});

const theme = (locale: Locale, config: CreatorThemeConfig = { template: "atelier" }) => resolveCreatorTheme(config, { rtlScript: locale === "ar" });
const poster = (locale: Locale, blocks: Page["blocks"], preview = false) => html(createElement(PosterRenderer, { page: page(locale, blocks), theme: theme(locale), preview, now: NOW }), locale);

/** The block's own markup: its mark (`data-block`) on the page's box that takes no room, to the end of the block. */
const blockOf = (markup: string, id: string): string => {
  const start = markup.indexOf(`data-block="${id}"`);
  expect(start, id).toBeGreaterThan(-1);
  const open = markup.lastIndexOf("<div", start);
  let depth = 0;
  for (const match of markup.slice(open).matchAll(/<(\/?)div\b[^>]*>/g)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return markup.slice(open, open + match.index + match[0].length);
  }
  throw new Error(`unclosed block ${id}`);
};

/** The clip as HeroMotionIsland draws it: our own file, hidden from assistive tech, silent, looped, loaded only when it plays. */
const VIDEO = /<video src="\/media\/motion\/lina\.mp4" aria-hidden="true" tabindex="-1" muted="" loop="" playsInline="" preload="none" disablePictureInPicture="" class="[^"]*"/;

describe("an image block's moving picture on Poster", () => {
  it("loops over the picture, which keeps its description, with a button in its corner", () => {
    const block = blockOf(poster("en", [film()]), "film");
    expect(block).toContain("data-picture-clip");
    expect(block).toMatch(VIDEO);
    expect(block).toContain(`alt="${ALT}"`);
    // The picture comes first, the clip over it, both in the picture's frame; the button after them.
    expect(block.indexOf("<img")).toBeLessThan(block.indexOf("<video"));
    expect(block.indexOf("<video")).toBeLessThan(block.indexOf("<button"));
    // The frame has a fill of its own, so before the still arrives it reads as a picture's place, not a hole in the page.
    expect(block).toMatch(/<span data-picture-clip="true" class="relative block aspect-portrait overflow-hidden rounded-creator-card bg-creator-surface-2">/);
    // The button: the hero's glass disc at the inline end (it mirrors in Arabic), 32 px, a 44 px hit area on touch, its own ring.
    const button = /<button type="button" aria-label="Play the moving picture" class="([^"]*)"/.exec(block)?.[1] ?? "";
    for (const name of ["absolute", "end-3", "top-3", "size-control-sm", "before:absolute", "before:inset-0", "pointer-coarse:before:-inset-2", "focus-visible:focus-ring", "rounded-full", "border-creator-line", "bg-creator-glass"]) {
      expect(button.split(" "), name).toContain(name);
    }
    // Fades in on its first frame; for reduced motion it never starts on its own (the island) and appears without a fade.
    expect(block).toMatch(/<video[^>]*class="[^"]*\btransition-opacity\b[^"]*\bduration-slow\b[^"]*\bopacity-0\b/);
    expect(/<video[^>]*class="([^"]*)"/.exec(block)?.[1]?.split(" ")).toContain("motion-reduce:transition-none");
  });

  it("stays one link with an address: the picture and the clip inside it, the button after it (no button in a link)", () => {
    const block = blockOf(poster("en", [film({ url: "https://example.com/book" })]), "film");
    const link = /<a href="https:\/\/example\.com\/book" class="([^"]*)">([\s\S]*?)<\/a>/.exec(block);
    expect(link, "the link").not.toBeNull();
    const [, classes = "", inside = ""] = link ?? [];
    // The whole picture is the link, as before (`pressable`: its hover tint, its press and its focus ring).
    expect(classes).toContain("block rounded-creator-card");
    expect(classes).toContain("focus-visible:focus-ring");
    expect(inside).toContain(`alt="${ALT}"`);
    expect(inside).toMatch(VIDEO);
    expect(inside).not.toContain("<button");
    // The clip lets every tap through to the link under it.
    expect(/<video[^>]*class="([^"]*)"/.exec(inside)?.[1]?.split(" ")).toContain("pointer-events-none");
    // The button is the link's sibling, in the box around both (its corner's frame); Tab reaches the link, then it.
    expect(block).toMatch(/^<div class="contents" data-block="film"><div data-picture-clip="true" class="relative"><a href=/);
    expect(block.indexOf("</a>")).toBeLessThan(block.indexOf("<button"));
    expect(block.match(/<a\b/g)).toHaveLength(1);
    expect(block.match(/<button\b/g)).toHaveLength(1);
  });

  it("gives the button the white ring on a dark picture, where the page's accent ring would be under 3 : 1", () => {
    const ring = (tone?: "light" | "dark", url?: string): string[] => {
      const image = { src: "sample:ex-motion-lina", alt: ALT, w: 720, h: 900, ...(tone ? { tone } : {}) };
      const block = blockOf(poster("en", [film({ image, ...(url ? { url } : {}) })]), "film");
      return (/<button type="button" aria-label="Play the moving picture" class="([^"]*)"/.exec(block)?.[1] ?? "").split(" ");
    };
    for (const url of [undefined, "https://example.com/book"]) {
      expect(ring("dark", url), `dark ${String(url)}`).toContain("focus-visible:focus-ring-inverse");
      expect(ring("dark", url), `dark ${String(url)}`).not.toContain("focus-visible:focus-ring");
      for (const tone of ["light", undefined] as const) {
        expect(ring(tone, url), `${String(tone)} ${String(url)}`).toContain("focus-visible:focus-ring");
        expect(ring(tone, url), `${String(tone)} ${String(url)}`).not.toContain("focus-visible:focus-ring-inverse");
      }
    }
  });

  it("names its button in every language, and sits at the inline end in Arabic too (end-3 mirrors)", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const markup = poster(locale, [film({ url: "https://example.com/book" })]);
      expect(markup, locale).toContain(`aria-label="${PLAY[locale]}"`);
      expect(markup, locale).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      expect(blockOf(markup, "film"), locale).toMatch(/<button [^>]*class="absolute end-3 top-3 /);
    }
  });

  it("is cropped where the picture is, so nothing jumps as it fades in", () => {
    const block = blockOf(poster("en", [film({ image: { src: "sample:ex-motion-lina", alt: ALT, focal: [0.5, 0.25] } })]), "film");
    expect(block).toMatch(/<img[^>]*style="[^"]*object-position:50% 25%;/);
    expect(block).toMatch(/<video[^>]*style="object-position:50% 25%"/);
  });

  it("draws a picture without a clip as it always did", () => {
    const still = blockOf(poster("en", [film({ motion: undefined })]), "film");
    expect(still).not.toContain("<video");
    expect(still).not.toContain("<button");
    expect(still).not.toContain("data-picture-clip");
    // No fill behind a still picture (F5): a transparent picture keeps the page behind it. Only a moving picture's
    // frame has one, for the moment before its still and clip arrive.
    expect(still).toMatch(/^<div class="contents" data-block="film"><span class="relative block aspect-portrait overflow-hidden rounded-creator-card"><img/);
    expect(still).not.toContain("bg-creator-surface-2");
    const linked = blockOf(poster("en", [film({ motion: undefined, url: "https://example.com/book" })]), "film");
    expect(linked).toMatch(/^<div class="contents" data-block="film"><a href="https:\/\/example\.com\/book" class="[^"]*"><span class="relative block aspect-portrait/);
  });

  it("plays no clip it cannot serve, and keeps the picture and its link", () => {
    for (const src of ["sample:motion-../../x", "sample:motion-Lina", "http://cdn.example.com/loop.mp4", "/media/motion/lina.mp4"]) {
      const block = blockOf(poster("en", [film({ motion: { src }, url: "https://example.com/book" })]), "film");
      expect(block, src).not.toContain("<video");
      expect(block, src).not.toContain("<button");
      expect(block, src).toContain('<a href="https://example.com/book"');
      expect(block, src).toContain(`alt="${ALT}"`);
    }
  });

  it("plays the owner's own https link in the editor's preview (ADR 0024); public pages keep only Linkyo's clips", () => {
    const block = blockOf(poster("en", [film({ motion: { src: "https://cdn.example.com/own.mp4" } })], true), "film");
    expect(block).toContain('src="https://cdn.example.com/own.mp4"');
  });
});

describe("an image block's moving picture in the other directions", () => {
  const directions = {
    gallery: (locale: Locale) => html(createElement(GalleryRenderer, { page: page(locale, [film()]), theme: theme(locale), now: NOW }), locale),
    stage: (locale: Locale) => html(createElement(StageRenderer, { page: page(locale, [film()]), theme: theme(locale), now: NOW }), locale),
    mosaic: (locale: Locale) => html(createElement(MosaicRenderer, { page: page(locale, [film()]), theme: theme(locale), now: NOW }), locale),
  };

  for (const [name, render] of Object.entries(directions)) {
    it(`${name}: loops over the picture, which keeps its description, with the button`, () => {
      for (const locale of ["de", "en", "ar"] as const) {
        const markup = render(locale);
        expect(markup, `${name} ${locale}`).toMatch(VIDEO);
        expect(markup, `${name} ${locale}`).toContain(`alt="${ALT}"`);
        expect(markup, `${name} ${locale}`).toContain(`aria-label="${PLAY[locale]}"`);
        expect(markup.indexOf("<img"), `${name} ${locale}`).toBeLessThan(markup.lastIndexOf("<video"));
      }
    });
  }
});

describe("an image block's moving picture on a canvas page (ADR 0093)", () => {
  const config = PREVIEWS.elijahbuchan?.theme ?? {};

  it("keeps the creator column: a 4 : 5 clip as wide as the column (560 px), beside its section's title", () => {
    expect(config.desktop).toBe("canvas");
    const found = previewPage("elijahbuchan", "en", NOW);
    if (!found) throw new Error("no page");
    const blocks: Page["blocks"] = [...found.page.blocks, { id: "film-title", type: "header", visible: true, highlight: false, title: "The film" }, film({ url: "https://example.com/book" })];
    const markup = html(createElement(PosterRenderer, { page: { ...found.page, blocks }, theme: theme("en", config), projectBase: "/en/p/elijahbuchan" }), "en");
    expect(markup).toContain('data-desktop="canvas"');
    // A section of its own (no media of the canvas): the title in the first four columns, the picture in the reading
    // column beside it, at most layout.creator wide.
    const section = /<section aria-labelledby="[^"]*"[^>]*>(?:(?!<section)[\s\S])*?data-block="film"/.exec(markup)?.[0] ?? "";
    expect(section).toContain("The film");
    expect(section).toContain("@work:col-span-8 @work:col-start-5 @work:max-w-creator");
    expect(blockOf(markup, "film")).toMatch(/<div data-picture-clip="true" class="relative"><a href="https:\/\/example\.com\/book" [^>]*><span class="relative block aspect-portrait /);
  });

  it("leads its section as a feature when links follow it: across the canvas, the film and its line in five columns, the links beside them", () => {
    const found = previewPage("elijahbuchan", "en", NOW);
    if (!found) throw new Error("no page");
    const link = (id: string): Page["blocks"][number] => ({ id, type: "link", visible: true, highlight: false, title: id, url: `https://example.com/${id}` });
    const blocks: Page["blocks"] = [
      ...found.page.blocks,
      { id: "film-title", type: "header", visible: true, highlight: false, title: "The film", action: { label: "Book", url: "https://example.com/book" } },
      film(),
      { id: "film-line", type: "text", visible: true, highlight: false, text: "Stock footage: candles." },
      link("one"),
      link("two"),
    ];
    const markup = html(createElement(PosterRenderer, { page: { ...found.page, blocks }, theme: theme("en", config), projectBase: "/en/p/elijahbuchan" }), "en");
    const section = /<section aria-labelledby="[^"]*"[^>]*>(?:(?!<section)[\s\S])*?data-block="film"(?:(?!<\/section>)[\s\S])*<\/section>/.exec(markup)?.[0] ?? "";
    expect(section).toContain("The film");
    // Under its title (its action at the end of the title's row), not beside it.
    expect(section).not.toContain("@work:col-span-8 @work:col-start-5");
    expect(section).toContain('data-section-action="head"');
    expect(section).toMatch(/<div data-film-feature="true" class="grid min-w-0 gap-3 @work:grid-cols-12 @work:items-start @work:gap-x-6"><div class="grid min-w-0 gap-3 @work:col-span-5">(?:(?!@work:col-span-7)[\s\S])*data-block="film"(?:(?!@work:col-span-7)[\s\S])*data-block="film-line"[\s\S]*?<div class="grid min-w-0 gap-3 @work:col-span-7">(?:(?!<\/section>)[\s\S])*data-block="one"[\s\S]*data-block="two"/);
  });
});
