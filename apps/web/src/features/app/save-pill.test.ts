import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clientMessages } from "@/i18n/client-messages";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { PublishBlock } from "./publishing/save-block";

/*
 * What the phone's bar says while the page is not saved (D5 contract, 4.9): one short word to see, and for screen
 * readers the whole reason, once. A page too large to save exists only with a real account, so its words are read here;
 * the rest is measured in a browser (e2e/save-pill-app.spec.ts).
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined, back: () => undefined }),
  usePathname: () => "/app",
}));
const now = vi.hoisted((): { block: PublishBlock | null; save: string } => ({ block: null, save: "saved" }));
vi.mock("./site-context", async (importOriginal) => ({ ...(await importOriginal<object>()), useSite: () => ({ save: now.save }) }));
vi.mock("./publishing/save-block", () => ({ usePublishBlock: () => now.block }));
vi.mock("./publishing/publishing-context", async (importOriginal) => ({ ...(await importOriginal<object>()), usePublishing: () => null }));

const { SaveStatus } = await import("./shell");

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

function render(locale: Locale, layout: "bar" | "compact" = "bar"): string {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages: clientMessages(MESSAGES[locale] as unknown as AbstractIntlMessages, "app"), children: createElement(SaveStatus, { layout }) }),
  );
}
/** The words on the screen from 360 px, and the words read out: what is neither an icon nor `aria-hidden`. */
const seen = (html: string) => [...html.matchAll(/<span[^>]*class="max-xs:sr-only"[^>]*>([^<]*)<\/span>/g)].map((match) => match[1]);
const read = (html: string) =>
  html
    .replace(/<svg.*?<\/svg>/g, "")
    .replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe.each(["de", "en", "ar"] as const)("the save pill in the phone's bar (%s)", (locale) => {
  const words = MESSAGES[locale].app.save;
  beforeEach(() => {
    now.block = null;
    now.save = "saved";
  });

  it("shows nothing while the page is saved, and says so to screen readers", () => {
    const html = render(locale);
    expect(html).toBe(`<p role="status" class="sr-only">${words.saved}</p>`);
  });

  it("a failed save: the short word, seen and read", () => {
    now.block = "error";
    const html = render(locale);
    expect(seen(html)).toEqual([words.short.failed]);
    expect(read(html)).toBe(words.short.failed);
    expect(html).toContain("bg-danger-subtle text-danger-strong");
  });

  it("a page too large: the short word to see, the reason to hear, once", () => {
    now.block = "tooLarge";
    const html = render(locale);
    expect(seen(html)).toEqual([words.short.failed]);
    // A press says the whole sentence; its name holds the visible word (WCAG 2.5.3).
    expect(html).toContain('<button type="button"');
    expect(read(html)).toBe(`${words.short.failed} ${words.tooLarge}`);
  });

  it("an unsaved legal notice: a link whose name holds the visible word and the whole sentence (WCAG 2.5.3)", () => {
    now.block = "unsavedLegal";
    const html = render(locale);
    expect(html).toContain('href="/app/settings/legal"');
    expect(seen(html)).toEqual([words.short.failed]);
    expect(read(html)).toBe(`${words.short.failed} ${words.unsavedLegal}`);
  });

  it("the folded rail keeps its glyph and the whole words", () => {
    now.block = "tooLarge";
    const html = render(locale, "compact");
    expect(seen(html)).toEqual([]);
    expect(read(html)).toBe(words.tooLarge);
  });
});
