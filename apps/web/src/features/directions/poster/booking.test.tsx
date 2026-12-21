import type { Block, Page } from "@linkyo/blocks";
import type { BookingContext, BookingOffer } from "@linkyo/blocks/booking";
import { withBookingOffer } from "@linkyo/blocks/booking-merge";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ELIJAH_THEME } from "@/features/previews/elijah";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { samplePage } from "../shared/sample";
import { PosterRenderer } from "./renderer";
import { posterSamplePage } from "./sample";

/**
 * The booking block as Poster draws it (ADR 0110 §7): the rows, the week and the derived action on the music sample in
 * every template; the section holding it never rises in; two columns on the canvas desktop; the bar's action when the
 * hero is full. The pages without the block are held by markup-golden.test.ts.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

const NOW = new Date("2026-11-30T12:00:00Z");
const MESSAGES = { de, ar };
type Locale = keyof typeof MESSAGES;

const OFFER: BookingOffer = {
  pageAction: true,
  places: [{ id: "p1", kind: "studio", label: "Studio" }],
  services: [
    { id: "s1", title: "Beratung", currency: "EUR", options: [{ id: "o1", minutes: 45, placeId: "p1", priceMode: "fixed", priceCents: 3900 }] },
    { id: "s2", title: "Coaching", currency: "EUR", options: [{ id: "o2", minutes: 60, placeId: "p1", priceMode: "from", priceCents: 6900 }, { id: "o3", minutes: 90, placeId: "p1", priceMode: "fixed", priceCents: 9900 }] },
  ],
};
const HOURS = { timeZone: "Europe/Berlin", days: [1, 2, 3].map((weekday) => ({ weekday, ranges: [[540, 1080]] as [number, number][] })) };
const kinds = { email: "E-Mail", phone: "Anrufen", whatsapp: "WhatsApp", calendar: "Termin buchen", cv: "Lebenslauf", link: "Ansehen" };
const ctx: BookingContext = { username: "milaaurel", hosts: [], hours: HOURS, now: NOW, words: { action: "Termin buchen", bar: "Buchen", subtitle: "Freie Zeiten ansehen", kinds } };
const booking: Block = { id: "book", type: "booking", visible: true, highlight: false, title: "Termine", hours: true };

const music = (locale: Locale): Page => {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "sampleContent" });
  const translate = (key: string) => t(key as never);
  return posterSamplePage(samplePage(locale, translate), translate);
};

/** The sample with the block before its first section title, through withBookingOffer. */
function withBlock(page: Page): Page {
  const at = page.blocks.findIndex((block) => block.type === "header");
  return withBookingOffer({ ...page, blocks: [...page.blocks.slice(0, at), booking, ...page.blocks.slice(at)] }, OFFER, ctx);
}

function render(page: Page, config: CreatorThemeConfig, locale: Locale = "de"): string {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: createElement(PosterRenderer, { page, theme, projectBase: `/${locale}/p/sample`, now: NOW }) }),
  );
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** The opening tags around the first element marked `mark`, outermost first (the markup is React's, well formed). */
function ancestors(markup: string, mark: string): string[] {
  const at = markup.indexOf(mark);
  if (at < 0) throw new Error(`no ${mark}`);
  const stack: string[] = [];
  for (const match of markup.slice(0, at).matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const [tag, closing, name = ""] = match;
    if (closing) stack.pop();
    else if (!VOID.has(name.toLowerCase()) && !tag.endsWith("/>")) stack.push(tag);
  }
  return stack;
}

/** The markup of the first element marked `mark`, up to its end. */
function element(markup: string, mark: string): string {
  const start = markup.lastIndexOf("<", markup.indexOf(mark));
  let depth = 0;
  for (const match of markup.slice(start).matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const [tag, closing, name = ""] = match;
    if (closing) depth--;
    else if (!VOID.has(name.toLowerCase()) && !tag.endsWith("/>")) depth++;
    if (depth === 0) return markup.slice(start, start + match.index + tag.length);
  }
  throw new Error(`${mark} never ends`);
}

const count = (markup: string, text: string): number => markup.split(text).length - 1;

describe("the booking block on a Poster page", () => {
  it.each(TEMPLATE_IDS)("%s: rows, week and the derived action; the section stands still", (template) => {
    const markup = render(withBlock(music("de")), { template });
    expect(count(markup, "data-booking=")).toBe(1);
    const block = element(markup, "data-booking=");
    expect([...block.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1])).toEqual(["/milaaurel/termin?service=s1&amp;place=p1&amp;minutes=45", "/milaaurel/termin?service=s2"]);
    expect(block).toContain("ab 69\u00a0€");
    expect(block).toContain("60 oder 90 Min.");
    expect(block).toContain('<bdi dir="ltr">9–18</bdi>');
    expect(block).toContain('aria-label="Termin wählen"');
    // One booking entry per kind: the derived action leads the page, the block has no foot action.
    expect(markup).toContain('data-block="booking-action"');
    expect(block).not.toContain("data-section-action");
    // The section around it never takes poster-reveal's fade.
    expect(ancestors(markup, "data-booking=").some((tag) => tag.includes("poster-reveal"))).toBe(false);
  });

  it("lets other sections keep their reveal", () => {
    const markup = render(withBlock(music("de")), { template: "nocturne" });
    const theme = resolveCreatorTheme({ template: "nocturne" });
    if (theme.layout.motion === "reveal") expect(markup).toContain("poster-reveal");
  });

  it("lays the rows in two columns on the canvas desktop", () => {
    const desk = element(render(withBlock(music("de")), { ...ELIJAH_THEME, desktop: "canvas" }), "data-booking=");
    expect(desk).toContain("@work:grid-cols-2");
    const column = element(render(withBlock(music("de")), { template: "atelier" }), "data-booking=");
    expect(column).not.toContain("@work:grid-cols-2");
  });

  it("reads the Arabic week right to left with each range left to right", () => {
    const block = element(render(withBlock(music("ar")), { template: "nocturne" }, "ar"), "data-booking=");
    expect(block).toContain('<bdi dir="ltr">9–18</bdi>');
    expect(block).toContain("الاثنين–الأربعاء");
  });

  it("gives the bar the derived action when the hero is full, and the block its foot action", () => {
    const links = (id: string): Block => ({ id, type: "link", visible: true, highlight: false, title: id, url: `https://example.com/${id}` });
    const page = music("de");
    const full = withBookingOffer({ ...page, blocks: [links("a"), links("b"), links("c"), { ...booking, title: undefined }] }, OFFER, ctx);
    const markup = render(full, { template: "nocturne" });
    expect(element(markup, "data-booking=")).toContain('href="/milaaurel/termin" data-block="book" data-section-action="foot"');
    expect(markup).toContain(">Buchen<");
  });
});
