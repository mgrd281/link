import type { Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { createTranslator, IntlErrorCode, NextIntlClientProvider, type AbstractIntlMessages, type IntlError } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { posterSamplePage } from "@/features/directions/poster/sample";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { samplePage } from "@/features/directions/shared/sample";
import { EXAMPLES } from "@/features/examples/catalog";
import { LOOKS, type Look } from "@/features/examples/looks";
import { PREVIEWS, previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { pickMessages, SITE_EXCLUDES } from "./client-messages";

/**
 * The website leaves out island words that no page under /p and no playground page renders
 * (`SITE_EXCLUDES`, PLAN I-15): the example pages, the prepared pages and the home page's playground
 * (the music sample, in every template) render here with those words taken out of the catalogue, and
 * none of them may miss one. A word an island reads only in a mode these pages never show may go;
 * a word one of them shows must stay in `SITE`.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("@/features/directions/poster/store-badges", () => ({
  hasBadges: () => false,
  StoreBadges: () => null,
}));

type Locale = "de" | "en" | "ar";
const CATALOGUES = { de, en, ar } as unknown as Record<Locale, AbstractIntlMessages>;
const NOW = new Date("2026-11-30T12:00:00Z");

interface Rendered {
  name: string;
  page: Page;
  theme: CreatorThemeConfig;
  locale: Locale;
  base: string;
}

/** Every page the website's words reach a browser with: examples, prepared pages, the playground's sample. */
function pages(): Rendered[] {
  const out: Rendered[] = [];
  for (const [slug, look] of Object.entries(LOOKS) as [string, Look][]) {
    const page = EXAMPLES[slug];
    if (page) out.push({ name: `example/${slug}`, page, theme: look.theme, locale: look.locale, base: `/${look.locale}/p/${slug}` });
  }
  for (const [slug, preview] of Object.entries(PREVIEWS)) {
    for (const locale of Object.keys(preview.pages) as Locale[]) {
      const found = previewPage(slug, locale, NOW);
      if (found) out.push({ name: `preview/${slug}/${locale}`, page: found.page, theme: preview.theme, locale, base: `/${locale}/p/${slug}` });
    }
  }
  for (const locale of ["de", "en", "ar"] as const) {
    const t = createTranslator({ locale, messages: CATALOGUES[locale], namespace: "sampleContent" });
    const translate = (key: string) => t(key as never);
    const page = posterSamplePage(samplePage(locale, translate), translate);
    for (const template of TEMPLATE_IDS) out.push({ name: `playground/${template}/${locale}`, page, theme: { template }, locale, base: `/${locale}/p/sample` });
  }
  return out;
}

const catalogues = new Map<string, AbstractIntlMessages>();
/** A language's whole catalogue without the excluded words (made once per language and list). */
function without(locale: Locale, excludes: readonly string[]): AbstractIntlMessages {
  const key = `${locale}:${excludes.join(",")}`;
  const known = catalogues.get(key);
  if (known) return known;
  const messages = pickMessages(CATALOGUES[locale], ["*", ...excludes]);
  catalogues.set(key, messages);
  return messages;
}

/** The message keys a page reads that the catalogue, without the excluded words, does not have. */
function missing({ page, theme, locale, base }: Rendered, excludes: readonly string[]): string[] {
  const keys: string[] = [];
  const onError = (error: IntlError) => {
    if (error.code === IntlErrorCode.MISSING_MESSAGE) keys.push(error.originalMessage ?? error.message);
  };
  const messages = without(locale, excludes);
  const resolved = resolveCreatorTheme(theme, { rtlScript: locale === "ar" });
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      timeZone: "Europe/Berlin",
      now: NOW,
      onError,
      children: createElement(PosterRenderer, { page, theme: resolved, projectBase: base }),
    }),
  );
  return keys;
}

describe("words left out of the website (SITE_EXCLUDES, PLAN I-15)", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("are `!` paths that exist in all three languages", () => {
    for (const entry of SITE_EXCLUDES) {
      expect(entry).toMatch(/^![A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)+$/);
      for (const locale of ["de", "en", "ar"] as const) expect(pickMessages(CATALOGUES[locale], [entry.slice(1)]), `${entry} in ${locale}`).not.toEqual({});
    }
  });

  it("would be caught if a page read one of them", () => {
    const [first] = pages();
    if (!first) throw new Error("no page to render");
    expect(missing(first, ["!creator"]).length).toBeGreaterThan(0);
  });

  it("are read by no example page, prepared page or playground page", () => {
    const all = pages();
    // Every example and prepared page, plus the playground's sample in every template and language.
    expect(all.length).toBeGreaterThan(Object.keys(LOOKS).length + TEMPLATE_IDS.length * 3);
    const failures = all.flatMap((rendered) => missing(rendered, SITE_EXCLUDES).map((key) => `${rendered.name}: ${key}`));
    expect(failures).toEqual([]);
  }, 300_000);
});
