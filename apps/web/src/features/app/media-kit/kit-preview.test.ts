import type { KitMode } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { kitHeadingId } from "@/features/media-kit/section";
import { MediaKitPage } from "@/features/media-kit/page";
import { sampleKitPage } from "@/features/media-kit/sample";
import { previewPage } from "@/features/previews/registry";
import { clientMessages } from "@/i18n/client-messages";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { NAV_ANCHORS } from "../routes";

import { KIT_MESSAGE_PATHS, kitWords, type KitMessages } from "./kit-messages";
import { KitMessagesContext, KitWords, previewHeadingId } from "./kit-words";

/**
 * The dashboard's kit (ADR 0095) speaks the page's language, whatever the dashboard's: the route hands the kit's
 * words in every language (`kitMessages`, only `KIT_MESSAGE_PATHS`), and `KitWords` wraps the kit in a provider of
 * its own. Rendered here under every dashboard language with every page language, as the aside and the owner's
 * full view draw it: no word may be missing, and none of the dashboard's.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const RAW = { de, en, ar };
// The catalogues as next-intl takes them (the JSON's own type is narrower than its message type).
const MESSAGES = RAW as unknown as Record<Locale, AbstractIntlMessages>;
const KIT_MESSAGES: KitMessages = { de: kitWords(MESSAGES.de), en: kitWords(MESSAGES.en), ar: kitWords(MESSAGES.ar) };
const NOW = new Date("2026-11-30T12:00:00Z");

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

/** The kit inside the dashboard's own provider (its `app` group in `dashboard`), as the editor and the full view draw it. */
function render(dashboard: Locale, page: ReturnType<typeof sampleKitPage>, mode: KitMode, inDashboard: boolean): string {
  const locale = page.profile.locale;
  const theme = resolveCreatorTheme({ template: "atelier" }, { rtlScript: locale === "ar" });
  const kit = createElement(MediaKitPage, { page, theme, mode, base: "https://linkyo.app/mila", inDashboard, share: !inDashboard ? false : undefined, now: NOW });
  const tree: ReactNode = createElement(KitMessagesContext.Provider, { value: KIT_MESSAGES }, createElement(KitWords, { locale, children: kit }));
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: dashboard,
      messages: clientMessages(MESSAGES[dashboard], "app"),
      timeZone: "Europe/Berlin",
      now: NOW,
      onError: (error: unknown) => errors.push(error),
      children: tree,
    }),
  );
}

const pages = (locale: Locale) => {
  const elijah = previewPage("elijahbuchan", locale, NOW)?.page;
  if (!elijah) throw new Error(`no Elijah in ${locale}`);
  return { elijah, sample: sampleKitPage(locale) };
};

describe("the dashboard's kit speaks the page's language (ADR 0095)", () => {
  for (const dashboard of LOCALES) {
    for (const pageLocale of LOCALES) {
      it(`a ${dashboard} dashboard draws a ${pageLocale} kit with every word in ${pageLocale}`, () => {
        const { elijah, sample } = pages(pageLocale);
        for (const [page, mode, inDashboard] of [
          [elijah, "owner", true],
          [sample, "owner", true],
          [elijah, "public", false],
          [sample, "public", false],
        ] as const) {
          const html = render(dashboard, page, mode, inDashboard);
          expect(errors, `${dashboard} → ${pageLocale} ${mode}`).toEqual([]);
          // Never a key in place of a word (the fallback writes the key's path).
          expect(html).not.toMatch(/mediaKit\.|creator\.(?:portfolio\.)?[a-z]+[A-Z]?/);
          expect(html).toContain(`lang="${pageLocale}"`);
        }
        // The section titles are the page's words, not the dashboard's.
        const own = RAW[pageLocale];
        expect(render(dashboard, elijah, "owner", true)).toContain(own.mediaKit.sections.reach);
      });
    }
  }

  it("hands over only the kit's words", () => {
    const words = kitWords(MESSAGES.en) as { mediaKit?: unknown; creator?: Record<string, unknown>; app?: unknown };
    expect(Object.keys(words).sort()).toEqual(["creator", "mediaKit"]);
    expect(words.app).toBeUndefined();
    // A few creator words, not the page's whole namespace.
    expect(Object.keys(words.creator ?? {}).length).toBeLessThan(12);
    for (const path of KIT_MESSAGE_PATHS) {
      let node: unknown = en;
      for (const key of path.split(".")) node = (node as Record<string, unknown>)[key];
      expect(node, path).toBeDefined();
    }
  });
});

describe("the kit beside the editor", () => {
  it("names its parts with ids that never meet the editor's (`mkp-*` against `kit-*`)", () => {
    const html = render("en", pages("en").sample, "owner", true);
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    const anchors = new Set<string>(Object.values(NAV_ANCHORS));
    for (const id of ids) expect(anchors.has(id ?? ""), id).toBe(false);
    // No section carries an address of its own in the dashboard.
    for (const key of ["reach", "audience", "collaborations", "work", "services", "contact", "kit"]) expect(ids).not.toContain(key);
  });

  it("finds the part being edited by the renderer's own heading id", () => {
    const parts = ["reach", "audience", "collaborations", "work", "testimonials", "services", "contact"] as const;
    for (const part of parts) expect(previewHeadingId(part)).toBe(kitHeadingId(part, true));
    const html = render("de", pages("de").elijah, "owner", true);
    // The owner sees every part (a placeholder where one is empty) but the testimonials, which Elijah has none of.
    for (const part of parts.filter((key) => key !== "testimonials")) expect(html, part).toContain(`id="${previewHeadingId(part)}"`);
    expect(render("en", pages("en").sample, "owner", true)).toContain(`id="${previewHeadingId("testimonials")}"`);
  });

  it("leaves Share out of the owner's full view: its address is the dashboard's", () => {
    const html = render("en", pages("en").elijah, "public", false);
    expect(html).toContain("data-kit-bar");
    expect(html).not.toMatch(/data-share|aria-label="Share"/);
  });
});
