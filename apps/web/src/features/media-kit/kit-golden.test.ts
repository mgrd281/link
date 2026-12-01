import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Page } from "@linkyo/blocks";
import type { KitMode } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { previewPage, PREVIEWS } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { MediaKitPage } from "./page";
import { paperStyle } from "./paper";
import { sampleKitPage } from "./sample";

/**
 * The media kit's markup as a fingerprint per kit (ADR 0095): the fictional sample kit at every limit under each of
 * the 17 templates in English and Arabic, and Elijah Buchan's kit in his three languages in each mode. A change that
 * should leave the kit alone must leave every fingerprint as it is.
 *
 * Refresh on purpose only, after a change that is meant to alter the kit, and say why in the commit:
 *   GOLDEN=write npx vitest run src/features/media-kit/kit-golden.test.ts
 */

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-11-30T12:00:00Z");
const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "kit-golden.json");

function fingerprint(page: Page, config: CreatorThemeConfig, locale: Locale, mode: KitMode, slug: string): string {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const inDashboard = mode === "owner";
  const address = `linkyo.app/${locale}/p/${slug}/media-kit`;
  const element = createElement(MediaKitPage, {
    page,
    theme,
    mode,
    base: `/${locale}/p/${slug}`,
    printAddress: inDashboard ? undefined : address,
    paper: inDashboard ? undefined : paperStyle(config, locale, address),
    inDashboard,
    now: NOW,
  });
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
  return createHash("sha256").update(html).digest("hex");
}

function fingerprints(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const locale of ["en", "ar"] as const) {
    const page = sampleKitPage(locale);
    for (const template of TEMPLATE_IDS) out[`sample/${template}/${locale}`] = fingerprint(page, { template }, locale, "public", "sample");
  }
  const elijah = PREVIEWS.elijahbuchan;
  for (const locale of ["en", "de", "ar"] as const) {
    const found = previewPage("elijahbuchan", locale, NOW);
    if (!elijah || !found) continue;
    for (const mode of ["public", "preview", "owner"] as const) out[`elijah/${locale}/${mode}`] = fingerprint(found.page, elijah.theme, locale, mode, "elijahbuchan");
  }
  return out;
}

describe("kit golden", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("leaves every kit's markup as it was", () => {
    const now = fingerprints();
    expect(Object.keys(now)).toHaveLength(2 * TEMPLATE_IDS.length + 9);
    if (process.env.GOLDEN === "write" || !existsSync(FILE)) {
      writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
      if (process.env.GOLDEN !== "write") throw new Error("kit-golden.json was missing and has been written; run the test again");
      return;
    }
    const before = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;
    const changed = Object.keys({ ...before, ...now }).filter((key) => before[key] !== now[key]);
    expect(changed).toEqual([]);
  }, 120_000);
});
