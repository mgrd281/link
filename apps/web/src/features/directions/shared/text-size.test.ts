import type { BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { GalleryRenderer } from "../gallery/renderer";
import { MosaicRenderer } from "../mosaic/renderer";
import { PosterRenderer } from "../poster/renderer";
import { StageRenderer } from "../stage/renderer";

// A text block's size: small print (a caption under a film, a note under prices, a map's credit) is set in the small
// size in every direction, muted like any text block; a text block without a size stays as it was.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

const NOW = new Date("2026-12-21T12:00:00Z");
const html = (element: ReactNode): string => renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", now: NOW, children: element }));
const text = (id: string, words: string, size?: "small"): BlockOf<"text"> => ({ id, type: "text", visible: true, highlight: false, text: words, ...(size ? { size } : {}) });
const page = (): Page => ({
  profile: { username: "chili", displayName: "Chili Massage", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, verified: false, locale: "de" },
  blocks: [text("body", "Ein Absatz."), text("small", "© OpenStreetMap · openstreetmap.org/copyright", "small")],
});
const theme = resolveCreatorTheme({ template: "atelier" });

/** The classes of the element that holds the words. */
const classOf = (markup: string, words: string): string => {
  const at = markup.indexOf(words);
  expect(at, words).toBeGreaterThan(-1);
  const open = markup.lastIndexOf("<", markup.lastIndexOf("class=", at));
  return /class="([^"]*)"/.exec(markup.slice(open, at))?.[1] ?? "";
};

const RENDERERS = {
  poster: () => html(createElement(PosterRenderer, { page: page(), theme, now: NOW })),
  gallery: () => html(createElement(GalleryRenderer, { page: page(), theme, now: NOW })),
  stage: () => html(createElement(StageRenderer, { page: page(), theme, now: NOW })),
  mosaic: () => html(createElement(MosaicRenderer, { page: page(), theme, now: NOW })),
};

describe("a text block's size", () => {
  it.each(Object.keys(RENDERERS) as (keyof typeof RENDERERS)[])("%s: small print in the small size, muted; other text as before", (name) => {
    const markup = RENDERERS[name]();
    const small = classOf(markup, "© OpenStreetMap");
    expect(small).toContain("text-small");
    expect(small).toContain("text-creator-fg-muted");
    expect(small).not.toContain("text-body");
    const body = classOf(markup, "Ein Absatz.");
    expect(body).toContain("text-body");
    expect(body).not.toContain("text-small");
  });

  it("keeps the line breaks the owner typed in the small print on Poster", () => {
    expect(classOf(RENDERERS.poster(), "© OpenStreetMap")).toContain("whitespace-pre-line");
  });
});
