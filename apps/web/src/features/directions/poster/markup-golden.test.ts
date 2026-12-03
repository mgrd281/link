import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { EXAMPLES } from "@/features/examples/catalog";
import { LOOKS, type Look } from "@/features/examples/looks";
import { ELIJAH_THEME } from "@/features/previews/elijah";
import { PREVIEWS, previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { samplePage } from "../shared/sample";
import { PosterRenderer } from "./renderer";
import { portfolioSample, posterSamplePage } from "./sample";

/**
 * The markup of every creator page the code itself knows, as a fingerprint per page: every template on
 * the music and the portfolio sample, every example and prepared page in each of its languages. A
 * change that should leave pages alone (an opt-in layout like the canvas desktop, ADR 0093) must leave
 * every fingerprint as it is. Elijah Buchan's page, the canvas pilot, is fingerprinted without its pilot
 * key, so his phone and tablet markup is held too.
 *
 * Refresh on purpose only, after a change that is meant to alter pages, and say why in the commit:
 *   GOLDEN=write npx vitest run src/features/directions/poster/markup-golden.test.ts
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({
  hasBadges: () => false,
  StoreBadges: () => null,
}));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-11-30T12:00:00Z");
const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "markup-golden.json");

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));

const hash = (markup: string): string => createHash("sha256").update(markup).digest("hex");

const musicSample = (locale: Locale): Page => {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "sampleContent" });
  const translate = (key: string) => t(key as never);
  return posterSamplePage(samplePage(locale, translate), translate);
};

function fingerprint(page: Page, config: CreatorThemeConfig, locale: Locale, base: string): string {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  // The golden's own instant (ADR 0097): the renderer leaves out the shows that ended by then, whatever day it runs.
  return hash(html(createElement(PosterRenderer, { page, theme, projectBase: base, now: NOW }), locale));
}

function fingerprints(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const locale of ["de", "en", "ar"] as const) {
    const music = musicSample(locale);
    const portfolio = portfolioSample(locale);
    for (const template of TEMPLATE_IDS) {
      out[`music/${template}/${locale}`] = fingerprint(music, { template }, locale, `/${locale}/p/sample`);
      out[`portfolio/${template}/${locale}`] = fingerprint(portfolio, { template }, locale, `/${locale}/p/sample`);
    }
  }
  for (const [slug, look] of Object.entries(LOOKS) as [string, Look][]) {
    const page = EXAMPLES[slug];
    if (page) out[`example/${slug}/${look.locale}`] = fingerprint(page, look.theme, look.locale, `/${look.locale}/p/${slug}`);
  }
  for (const [slug, preview] of Object.entries(PREVIEWS)) {
    for (const locale of Object.keys(preview.pages) as Locale[]) {
      const found = previewPage(slug, locale, NOW);
      if (!found) continue;
      // The canvas pilot is held without its key: what every narrower screen gets.
      const theme = slug === "elijahbuchan" ? ELIJAH_THEME : preview.theme;
      out[`preview/${slug}/${locale}`] = fingerprint(found.page, theme, locale, `/${locale}/p/${slug}`);
    }
  }
  return out;
}

describe("markup golden", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("leaves every page's markup as it was", () => {
    const now = fingerprints();
    if (process.env.GOLDEN === "write" || !existsSync(FILE)) {
      writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
      if (process.env.GOLDEN !== "write") throw new Error("markup-golden.json was missing and has been written; run the test again");
      return;
    }
    const before = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;
    const changed = Object.keys({ ...before, ...now }).filter((key) => before[key] !== now[key]);
    expect(changed).toEqual([]);
  }, 300_000);
});
