import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PREVIEWS, previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";
import { drawnAction, groupSections } from "./sections";

// A section's one action (ADR 0094, audit item 25), and the collaborations' roles (audit item 10), as the page draws
// them: rendered to HTML in Node.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-12-01T12:00:00Z");

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));

const base = { visible: true, highlight: false } as const;
const ALL = "https://shop.example.com/collections/all";
const header = (id: string, title: string, action?: { label: string; url: string }): BlockOf<"header"> => ({ ...base, id, type: "header", title, ...(action ? { action } : {}) });
const link = (id: string): BlockOf<"link"> => ({ ...base, id, type: "link", title: `Link ${id}`, url: `https://example.com/${id}` });
const product = (id: string): BlockOf<"product"> => ({ ...base, id, type: "product", title: id, price: 20, currency: "EUR", url: `https://shop.example.com/products/${id}`, image: { src: "sample:short-1", alt: id } });
const gallery: BlockOf<"gallery"> = { ...base, id: "pictures", type: "gallery", images: [1, 2, 3, 4, 5].map((n) => ({ src: `sample:short-${String(n)}`, alt: `Bild ${String(n)}` })) };

const page = (blocks: Block[], locale: Locale = "de"): Page => ({
  profile: { username: "mila", displayName: "Mila Aurel", bio: "Musik aus Hamburg.", avatar: { src: "sample:mila-hero", alt: "" }, hero: { src: "sample:mila-hero", alt: "" }, verified: false, locale },
  blocks,
});
const render = (blocks: Block[], config: CreatorThemeConfig, locale: Locale = "de"): string =>
  html(createElement(PosterRenderer, { page: page(blocks, locale), theme: resolveCreatorTheme(config, { rtlScript: locale === "ar" }) }), locale);

/** The section actions in a page's markup: where each stands and where it leads. */
const actions = (markup: string) =>
  [...markup.matchAll(/<a href="([^"]*)" data-block="([^"]*)" data-section-action="(head|foot)" class="([^"]*)">(.*?)<\/a>/g)].map((match) => ({
    url: match[1],
    block: match[2],
    place: match[3],
    className: match[4] ?? "",
    inner: match[5] ?? "",
  }));
/** A section's markup, from its opening tag to the next section's. */
const sectionOf = (markup: string, title: string): string => {
  const start = markup.lastIndexOf("<section", markup.indexOf(`>${title}</span>`));
  const next = markup.indexOf("<section", start + 1);
  return markup.slice(start, next === -1 ? undefined : next);
};

describe("a section's action (ADR 0094, audit item 25)", () => {
  const shop = [header("shop", "Shop", { label: "Alle Produkte", url: ALL }), product("a"), product("b"), product("c"), product("d")];

  it("is drawn only with its words and its address (a draft may hold one alone)", () => {
    expect(drawnAction(undefined)).toBeUndefined();
    expect(drawnAction({ label: "Alle Produkte", url: "" })).toBeUndefined();
    expect(drawnAction({ label: " ", url: ALL })).toBeUndefined();
    expect(drawnAction({ label: "Alle Produkte", url: ALL })).toEqual({ label: "Alle Produkte", url: ALL });
    expect(groupSections([header("shop", "Shop", { label: "Alle Produkte", url: "" }), product("a")])[0]).not.toHaveProperty("action");
    expect(groupSections(shop)[0]?.action).toEqual({ label: "Alle Produkte", url: ALL });
    // A section a titled block opens has none.
    expect(groupSections([{ ...gallery, title: "Bilder" }]).every((section) => section.action === undefined)).toBe(true);
  });

  it("in the column: one full-width secondary button under the section's content, at every width", () => {
    const markup = render(shop, { template: "nocturne" });
    const found = actions(markup);
    expect(found.map(({ url, block, place }) => ({ url, block, place }))).toEqual([{ url: ALL, block: "shop", place: "foot" }]);
    const [foot] = found;
    // A strong edge, no fill, the body colour, 44 px, the whole row; never hidden.
    for (const token of ["w-full", "min-h-touch-target", "border", "border-creator-line-strong", "rounded-creator-button", "text-creator-fg", "font-semibold", "focus-visible:focus-ring"]) {
      expect(foot?.className.split(" "), token).toContain(token);
    }
    expect(foot?.className).not.toMatch(/\bbg-creator-|\bhidden\b|@work:/);
    // The words in their own direction, then the arrow (outside them, so it turns around in Arabic).
    expect(foot?.inner).toMatch(/^<span dir="auto" class="[^"]*">Alle Produkte<\/span><svg[^>]*lucide-arrow-up-right/);
    // After the products: the last thing in the section.
    const section = sectionOf(markup, "Shop");
    expect(section.indexOf('data-section-action="foot"')).toBeGreaterThan(section.lastIndexOf("/products/"));
    expect(section).toMatch(/data-section-action="foot"[^>]*><span[^>]*>Alle Produkte<\/span><svg.*?<\/svg><\/a><\/section>/);
  });

  it("on the canvas: at the end of the title's row from layout.work, and under the content below it; one per width", () => {
    const markup = render(shop, { template: "atelier", desktop: "canvas" });
    const found = actions(markup);
    expect(found.map(({ place }) => place)).toEqual(["head", "foot"]);
    const [head, foot] = found;
    expect(head?.className.split(" ")).toEqual(expect.arrayContaining(["hidden", "@work:inline-flex", "before:absolute", "before:-inset-y-3"]));
    // A creator page's link: the link colour and bold, the body colour under the pointer (ADR 0041).
    expect(head?.className.split(" ")).toEqual(expect.arrayContaining(["text-creator-accent-text", "font-semibold", "hover:text-creator-fg"]));
    expect(head?.className).not.toMatch(/fg-muted/);
    expect(foot?.className.split(" ")).toContain("@work:hidden");
    // The head shares the title's row: the title takes the room, the action stands at its end.
    expect(markup).toMatch(/<div class="flex min-w-0 items-baseline justify-between gap-6"><h2 [^>]*class="[^"]*min-w-0 flex-1[^"]*"[^>]*>.*?<\/h2><a href="[^"]*" data-block="shop" data-section-action="head"/);
  });

  it("beside a title in its first columns, after a marker's count and on Laufbahn: under the content at every width", () => {
    // Links only: on the wide canvas the content stands beside its title.
    const beside = render([header("more", "Mehr", { label: "Alle Links", url: ALL }), link("a"), link("b")], { template: "werkbogen" });
    expect(actions(beside).map(({ place, className }) => ({ place, hidden: className.includes("hidden") }))).toEqual([{ place: "foot", hidden: false }]);
    // Werkbogen's marker titles keep their count at the row's end.
    const marker = render([header("pictures-title", "Bilder", { label: "Alle Bilder", url: ALL }), gallery], { template: "werkbogen" });
    expect(actions(marker).map(({ place }) => place)).toEqual(["foot"]);
    const laufbahn = render([header("more", "Mehr", { label: "Alle Links", url: ALL }), link("a")], { template: "laufbahn" });
    expect(actions(laufbahn).map(({ url, place, block }) => ({ url, place, block }))).toEqual([{ url: ALL, place: "foot", block: "more" }]);
  });

  it("without an action the section's markup is as it was", () => {
    for (const config of [{ template: "nocturne" }, { template: "atelier", desktop: "canvas" }, { template: "werkbogen" }] as const) {
      const markup = render([header("shop", "Shop"), product("a"), product("b")], config);
      expect(actions(markup)).toEqual([]);
      expect(markup).not.toContain("items-baseline justify-between gap-6");
    }
  });

  it("isolates a handle in its words, and turns its arrow around on an Arabic page", () => {
    const markup = render([header("more", "المزيد", { label: "تابعني @mila_aurel", url: "https://www.tiktok.com/@mila_aurel" }), link("a")], { template: "nocturne" }, "ar");
    const [foot] = actions(markup);
    expect(foot?.inner).toContain('<bdi dir="ltr">@mila_aurel</bdi>');
    // The arrow is outside the words' own direction, so it follows the page's (Icon marks it to mirror).
    expect(foot?.inner).toMatch(/<\/span><svg[^>]*data-icon-dir/);
  });
});

describe("Elijah Buchan's sections (audit items 10 and 25)", () => {
  const theme = PREVIEWS.elijahbuchan?.theme ?? {};
  const WORDS: Record<Locale, { all: string; channel: string; capsule: string; sponsored: string }> = {
    en: { all: "All products", channel: "YouTube channel", capsule: "Capsule collection · 13 stores · 2025", sponsored: "Sponsored post" },
    de: { all: "Alle Produkte", channel: "YouTube-Kanal", capsule: "Capsule-Kollektion · 13 Läden · 2025", sponsored: "Gesponserter Beitrag" },
    ar: { all: "كل المنتجات", channel: "قناة YouTube", capsule: "تشكيلة كبسولة · 13 متجرًا · 2025", sponsored: "منشور مموَّل" },
  };
  for (const locale of ["en", "de", "ar"] as const) {
    it(`${locale}: Shop ends in every product and Videos in his channel; the collaborations say what each was`, () => {
      const found = previewPage("elijahbuchan", locale, NOW);
      if (!found) throw new Error("no page");
      const markup = html(createElement(PosterRenderer, { page: found.page, theme: resolveCreatorTheme(theme, { rtlScript: locale === "ar" }) }), locale);
      const drawn = actions(markup);
      // Each in the title's row on the canvas and under the section below it: two sections, one action each.
      expect(drawn.map(({ url, block, place }) => `${place} ${block} ${url ?? ""}`)).toEqual([
        "head store https://buchan.store/collections/all",
        "foot store https://buchan.store/collections/all",
        "head videos https://www.youtube.com/@elijahbuchan",
        "foot videos https://www.youtube.com/@elijahbuchan",
      ]);
      const words = drawn.map(({ inner }) => /<span dir="auto"[^>]*>([^<]*)<\/span>/.exec(inner)?.[1]);
      expect(words).toEqual([WORDS[locale].all, WORDS[locale].all, WORDS[locale].channel, WORDS[locale].channel]);
      // The roles the renderer used to drop (the audit counted "Capsule collection" zero times in the page).
      expect(markup).toContain(`>${WORDS[locale].capsule}</span>`);
      expect(markup).toContain(`>${WORDS[locale].sponsored}</span>`);
      // Four across on the products' lines from layout.work, two across on a phone.
      expect(markup).toContain('<ul class="grid grid-cols-2 gap-x-3 @work:grid-cols-4 @work:gap-x-6">');
    });
  }
});
