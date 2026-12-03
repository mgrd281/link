import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { KitNotFound } from "./kit-not-found";

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

// The address the browser shows: a creator's (`/<username>/media-kit`) or a prepared page's (`/<locale>/p/<slug>/media-kit`).
let params: Record<string, string> = {};
vi.mock("next/navigation", () => ({ useParams: () => params }));

/** Every language's two lines, as the not-found files pass them. */
const words = Object.fromEntries((Object.keys(MESSAGES) as Locale[]).map((locale) => [locale, MESSAGES[locale].mediaKit.notFound]));

/** The page inside a provider that speaks `provided` (the layout's language). */
const render = (provided: Locale) =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: provided, messages: {}, timeZone: "Europe/Berlin", children: createElement(KitNotFound, { words, fallback: "de" }) }));

describe("a media kit that is not there (ADR 0095)", () => {
  beforeEach(() => {
    params = {};
  });

  it("speaks a creator's page's own language, which the /u layout's provider speaks, and leads to the page", () => {
    params = { username: "mila" };
    for (const locale of ["ar", "en", "de"] as const) {
      const html = render(locale);
      expect(html, locale).toContain(MESSAGES[locale].mediaKit.notFound.title);
      expect(html, locale).toContain('href="/mila"');
    }
  });

  it("speaks a prepared page's address language, whatever the provider says, and leads to the page", () => {
    params = { locale: "ar", slug: "elijahbuchan" };
    const html = render("de");
    expect(html).toContain(ar.mediaKit.notFound.title);
    expect(html).toContain('href="/ar/p/elijahbuchan"');
  });
});
