import type { Block, Page } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { PosterRenderer } from "./renderer";

// A hero photo's fade into the page. By default the portrait fades from 45 % of its height and the name overlaps the
// fade by spacing-16. A photo whose lower part matters (his crossed arms) asks for the short fade: it fades only in its
// last spacing-6 band, the name overlaps by spacing-6, and a hero that opens with actions caps the photo by spacing-10
// more, so the name and the first actions still fit the first view. On a canvas page the photo beside the words never
// fades as the hero leaves (`poster-hero-hold`).

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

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
    expect(classes).toEqual(expect.arrayContaining(["mask-b-from-80%", "mask-b-to-[calc(100%-var(--spacing-6))]", "max-h-[calc(100svh-2*var(--spacing-24)-var(--spacing-10))]"]));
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
