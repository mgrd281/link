import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DESKTOP_QR_FOOT, DESKTOP_QR_SHOWN, DESKTOP_QR_SIDE, DESKTOP_QR_TITLE_ID } from "@/features/creator/desktop-qr";
import { clientMessages } from "@/i18n/client-messages";
import { qrInk, qrModules } from "@/lib/qr";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { DesktopQrPreviewInner } from "./desktop-qr-inner";
import { DESKTOP_QR_MESSAGE_PATHS, desktopQrWords, loadDesktopQrMessages, type DesktopQrMessages } from "./desktop-qr-messages";

/**
 * Settings › Sichtbarkeit's preview of the page's QR code on computers (ADR 0101, spec §3.1, §10.1 item 12) speaks the
 * page's language, whatever the dashboard's: the route hands the box's words in every language (`qrMessages`, only
 * `DESKTOP_QR_MESSAGE_PATHS`) and the inner module nests a provider of the page's language. Rendered here under every
 * dashboard language with every page language, as the pane draws it: no word may be missing, none may be the
 * dashboard's, and the box's `lang` and `dir` are the page's.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const RAW = { de, en, ar };
// The catalogues as next-intl takes them (the JSON's own type is narrower than its message type).
const MESSAGES = RAW as unknown as Record<Locale, AbstractIntlMessages>;
const QR_MESSAGES: DesktopQrMessages = { de: desktopQrWords(MESSAGES.de), en: desktopQrWords(MESSAGES.en), ar: desktopQrWords(MESSAGES.ar) };
const VALUE = "https://link-web-one.vercel.app/mila";
const CONFIG: CreatorThemeConfig = { template: "nocturne" };

const errors: unknown[] = [];
beforeEach(() => {
  errors.length = 0;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** The preview inside the dashboard's own provider (its `app` group in `dashboard`), as the pane draws it. */
function render(dashboard: Locale, page: Locale, { value = VALUE, config = CONFIG, qrMessages = QR_MESSAGES }: { value?: string; config?: CreatorThemeConfig; qrMessages?: DesktopQrMessages } = {}): string {
  const theme = resolveCreatorTheme(config, { rtlScript: page === "ar" });
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: dashboard,
      messages: clientMessages(MESSAGES[dashboard], "app"),
      timeZone: "Europe/Berlin",
      onError: (error: unknown) => errors.push(error),
      children: createElement(DesktopQrPreviewInner, { value, config, theme, pageLocale: page, qrMessages }),
    }),
  );
}

const unescape = (html: string) => html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

describe("the Visibility pane's QR preview speaks the page's language (ADR 0101)", () => {
  for (const dashboard of LOCALES) {
    for (const page of LOCALES) {
      it(`a ${dashboard} dashboard draws a ${page} page's box with every word in ${page}`, () => {
        const html = render(dashboard, page);
        expect(errors, `${dashboard} → ${page}`).toEqual([]);
        expect(html).not.toContain("MISSING_MESSAGE");
        // Never a key in place of a word (the fallback writes the key's path).
        expect(html).not.toMatch(/creator\.desktopQr|desktopQr\.(?:title|hint|label)/);
        const words = RAW[page].creator.desktopQr;
        const text = unescape(html);
        expect(text).toContain(words.title);
        expect(text).toContain(words.hint);
        expect(text).toContain(`aria-label="${words.label.replace("{address}", "link-web-one.vercel.app/mila")}"`);
        // Marked with the page's language and direction, so the words and their marking agree.
        expect(html).toContain(`<div data-desktop-qr-preview="" lang="${page}" dir="${page === "ar" ? "rtl" : "ltr"}"`);
        for (const other of LOCALES.filter((locale) => RAW[locale].creator.desktopQr.title !== words.title)) {
          expect(text, other).not.toContain(RAW[other].creator.desktopQr.title);
        }
      });
    }
  }

  it("draws a German dashboard's Arabic page in Arabic, right to left", () => {
    const html = unescape(render("de", "ar"));
    expect(html).toContain("هذه الصفحة على هاتفك");
    expect(html).toContain('lang="ar" dir="rtl"');
    expect(html).not.toContain("Diese Seite auf dem Handy");
    expect(errors).toEqual([]);
  });

  it("is the card alone: no landmark, no id, none of the page box's place or visibility classes", () => {
    const html = render("en", "en");
    expect(html).not.toContain("<aside");
    expect(html).not.toMatch(/ id="/);
    expect(html).not.toContain(DESKTOP_QR_TITLE_ID);
    expect(html).not.toContain("data-desktop-qr=");
    const drawn = new Set([...html.matchAll(/ class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/)));
    const placed = [...Object.values(DESKTOP_QR_SHOWN), ...Object.values(DESKTOP_QR_SIDE).flatMap(({ ltr, rtl }) => [ltr, rtl]), ...Object.values(DESKTOP_QR_FOOT)].flatMap((classes) => classes.split(/\s+/)).filter(Boolean);
    expect(placed.length).toBeGreaterThan(10);
    for (const token of placed) expect(drawn.has(token), token).toBe(false);
    expect(html).not.toMatch(/shadow|underline|transition|animate-/);
  });

  it("draws the code it is given in the page's ink, and never marks it", () => {
    for (const config of [CONFIG, { template: "daylight" }, { template: "folio" }] satisfies CreatorThemeConfig[]) {
      const html = render("de", "de", { config });
      expect(html).toContain(`d="${qrModules(VALUE).path}"`);
      expect(html).toContain(`fill:${qrInk(config)}`);
      expect(html).toContain('role="img"');
    }
    expect(render("de", "de")).not.toContain("src=");
    // A demo account's code (Linkyo's start page) is read out by its address too.
    expect(unescape(render("ar", "de", { value: "http://localhost:3102/ar" }))).toContain('aria-label="QR-Code zu localhost:3102/ar"');
  });

  it("draws nothing for a value no code can hold, and does not fail the pane", () => {
    expect(render("de", "de", { value: "x".repeat(4000) })).toBe("");
    expect(render("de", "de", { value: "/mila" })).toBe("");
  });
});

describe("the words the route hands over", () => {
  it("hands over only the box's words", () => {
    for (const locale of LOCALES) {
      const words = desktopQrWords(MESSAGES[locale]) as { creator?: Record<string, unknown>; app?: unknown };
      expect(Object.keys(words)).toEqual(["creator"]);
      expect(Object.keys(words.creator ?? {})).toEqual(["desktopQr"]);
      expect(words.creator?.desktopQr).toEqual(RAW[locale].creator.desktopQr);
    }
    for (const path of DESKTOP_QR_MESSAGE_PATHS) {
      let node: unknown = en;
      for (const key of path.split(".")) node = (node as Record<string, unknown>)[key];
      expect(node, path).toBeDefined();
    }
  });

  it("loads each language's catalogue once and keeps the box's words of each", async () => {
    const asked: string[] = [];
    const loaded = await loadDesktopQrMessages((locale) => {
      asked.push(locale);
      return Promise.resolve(MESSAGES[locale]);
    });
    expect(asked.sort()).toEqual(["ar", "de", "en"]);
    expect(loaded).toEqual(QR_MESSAGES);
    // Handed to the pane, they draw the same box.
    expect(render("en", "ar", { qrMessages: loaded })).toBe(render("en", "ar"));
  });
});
