import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";
import { isRowBlock } from "./sections";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

/**
 * A link's code (ADR 0094, audit item 22): a chip and a copy button under the button, outside the link;
 * the creator's own second line on two lines before an ellipsis, the address Linkyo writes on one.
 */

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: new Date("2026-12-01T12:00:00Z"), children: element }));

const base = { visible: true, highlight: false } as const;
const link = (patch: Partial<BlockOf<"link">> = {}): BlockOf<"link"> => ({ ...base, id: "club", type: "link", title: "10% off your first order", url: "https://shop.example.com/club", ...patch });

function render(blocks: Block[], locale: Locale = "en", config: CreatorThemeConfig = { template: "atelier" }): string {
  const page: Page = { profile: { username: "nora", displayName: "Nora", bio: "", avatar: { src: "sample:mila-avatar", alt: "Nora" }, verified: false, locale }, blocks };
  return html(createElement(PosterRenderer, { page, theme: resolveCreatorTheme(config, { rtlScript: locale === "ar" }) }), locale);
}

/** The element that opens at `start` in `markup`, up to its matching close tag (no nesting of the same tag assumed). */
function element(markup: string, start: number, tag: string): string {
  const end = markup.indexOf(`</${tag}>`, start);
  return markup.slice(start, end + tag.length + 3);
}

/** The <a> that leads to `href`. */
const anchor = (markup: string, href: string): string => element(markup, markup.indexOf(`<a href="${href}"`), "a");
/** The code's row: from its marker to the end of the copy button's live region. */
function chip(markup: string): string {
  const start = markup.lastIndexOf("<div", markup.indexOf("data-link-code"));
  const live = markup.indexOf('aria-live="polite"', start);
  return markup.slice(start, markup.indexOf("</span>", live) + "</span>".length);
}

describe("a link's code", () => {
  it("stands under the button, outside the link: the link holds no button and no code", () => {
    const markup = render([link({ code: "WELCOME10", subtitle: "Join the free Members Club" })]);
    const a = anchor(markup, "https://shop.example.com/club");
    expect(a).not.toContain("<button");
    expect(a).not.toContain("WELCOME10");
    expect(a).not.toContain("data-link-code");
    // The link and the chip are siblings in one wrapper, the link first.
    expect(markup).toMatch(/<div class="grid min-w-0 gap-2"><a href="https:\/\/shop\.example\.com\/club"[^]*?<\/a><div data-link-code/);
  });

  it("shows the code left to right, selectable whole, beside a button named for what it copies", () => {
    const row = chip(render([link({ code: "WELCOME10" })]));
    expect(row).toContain('<bdi dir="ltr" class="min-w-0 font-mono font-semibold tracking-wide wrap-anywhere select-all">WELCOME10</bdi>');
    expect(row).toContain('aria-label="Copy code WELCOME10"');
    // "Code WELCOME10" is one phrase: the word, a space, the code.
    expect(row).toMatch(/>Code<\/span> <bdi/);
    // The live region is there from the start, empty until a copy.
    expect(row).toContain('<span aria-live="polite" class="sr-only"></span>');
  });

  it("names the button and the code in each language, without capitals or letter-spacing on Arabic", () => {
    expect(chip(render([link({ code: "WELCOME10" })], "de"))).toContain('aria-label="Code WELCOME10 kopieren"');
    const arabic = chip(render([link({ code: "WELCOME10" })], "ar"));
    expect(arabic).toContain('aria-label="انسخ الرمز WELCOME10"');
    expect(arabic).toContain(">الرمز</span>");
    // Capitals only in German and English (uppercase-latin); the tracking scale is 0 in Arabic (the token build).
    expect(arabic).toContain("tracking-wide uppercase-latin");
    expect(arabic).not.toMatch(/rtl:tracking|rtl:normal-case/);
  });

  it("is at least 44 px high, part and button, in the spot under its label with a strong edge, and the button goes without JavaScript", () => {
    const row = chip(render([link({ code: "WELCOME10" })]));
    const [text, button] = [row.slice(row.indexOf("<p"), row.indexOf("</p>")), row.slice(row.indexOf("<button"), row.indexOf("</button>"))];
    for (const part of [text, button]) {
      expect(part).toContain("min-h-touch-target");
      expect(part).toContain("bg-creator-spot");
      expect(part).toContain("text-creator-spot-fg");
      expect(part).toContain("border-creator-line-strong");
    }
    expect(button).toContain("w-touch-target");
    expect(button).toContain("[@media(scripting:none)]:hidden");
    // Without the button the text closes its own edge.
    expect(text).toContain("[@media(scripting:none)]:border-e");
    expect(row).not.toMatch(/shadow|underline/);
  });

  it("takes the page's spot when it has one, and surface-2 with the body colour when not, from the same classes", () => {
    const spot = render([link({ code: "WELCOME10" })], "en", { template: "atelier", accent: creatorTokens.swatches.umber, neutral: creatorTokens.swatches.umber, tint: 0.3, spot: creatorTokens.swatches.chartreuse });
    expect(spot).toContain("--creator-spot:#D9F523");
    expect(spot).toContain("--creator-spot-fg:#473A33");
    const plain = render([link({ code: "WELCOME10" })]);
    expect(plain).not.toContain("--creator-spot");
    expect(chip(plain)).toContain("bg-creator-spot");
  });

  it("leaves a link without a code exactly as it was: no wrapper, no chip", () => {
    const markup = render([link({ subtitle: "Join the free Members Club" })]);
    expect(markup).not.toContain("data-link-code");
    expect(markup).not.toContain('<div class="grid min-w-0 gap-2"><a');
  });

  it("keeps a link with a picture and a code a button, so the code has its room", () => {
    const thumbnail = { src: "sample:mila-avatar", alt: "" };
    expect(isRowBlock(link({ thumbnail }))).toBe(true);
    expect(isRowBlock(link({ thumbnail, code: "WELCOME10" }))).toBe(false);
    expect(render([link({ thumbnail, code: "WELCOME10" })])).toContain("data-link-code");
  });
});

describe("a link's second line", () => {
  it("takes two lines before an ellipsis when the creator wrote it, and one for the address Linkyo writes", () => {
    const own = anchor(render([link({ subtitle: "Join the free Members Club · code WELCOME10" })]), "https://shop.example.com/club");
    expect(own).toMatch(/line-clamp-2">Join the free Members Club · code WELCOME10</);
    expect(own).not.toMatch(/truncate">Join/);
    const address = anchor(render([link()]), "https://shop.example.com/club");
    expect(address).toMatch(/truncate"><bdi dir="ltr">shop\.example\.com<\/bdi>/);
  });

  it("sets the title in lines of even length, still two at most", () => {
    const a = anchor(render([link()]), "https://shop.example.com/club");
    expect(a).toMatch(/line-clamp-2 text-body-lg leading-snug font-semibold text-balance rtl:leading-normal">10% off your first order</);
  });

  it("gives an Arabic title room for the dots below its last line (clamped, the box would cut them off)", () => {
    const a = anchor(render([link({ title: "مساج لومي لومي" })]), "https://shop.example.com/club");
    expect(a).toMatch(/line-clamp-2[^"]* rtl:leading-normal">مساج لومي لومي</);
  });
});

describe("Elijah Buchan's Members Club (ADR 0094)", () => {
  it("has WELCOME10 to copy under the button, in de, en and ar, and nothing else on his page takes the spot", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const found = previewPage("elijahbuchan", locale);
      if (!found) throw new Error(`no ${locale} page`);
      const markup = html(
        createElement(PosterRenderer, { page: found.page, theme: resolveCreatorTheme(found.preview.theme, { rtlScript: locale === "ar" }), projectBase: `/${locale}/p/elijahbuchan` }),
        locale,
      );
      expect(markup.match(/data-link-code/g)).toHaveLength(1);
      expect(chip(markup)).toContain(">WELCOME10</bdi>");
      // The lime is on the chip alone: its two parts and no other element.
      expect(markup.match(/bg-creator-spot/g)).toHaveLength(2);
      const club = anchor(markup, "https://buchan.store/pages/loyalty-program");
      expect(club).not.toContain("<button");
      // No badge: the offer is the title.
      expect(club).not.toMatch(/rounded-full px-2 py-0\.5 text-caption/);
    }
  });
});
