import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PosterRenderer } from "./renderer";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({ hasBadges: () => false, StoreBadges: () => null }));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: new Date("2026-12-01T12:00:00Z"), children: element }));

function elijah(locale: Locale, verifiedExample: boolean): string {
  const found = previewPage("elijahbuchan", locale);
  if (!found) throw new Error(`no ${locale} page`);
  const theme = resolveCreatorTheme(found.preview.theme, { rtlScript: locale === "ar" });
  return html(createElement(PosterRenderer, { page: found.page, theme, projectBase: `/${locale}/p/elijahbuchan`, verifiedExample }), locale);
}

describe("the verified mark on a preview (audit item 46)", () => {
  it("is named as an example on his preview, in each language", () => {
    expect(elijah("en", true)).toContain('aria-label="Verified mark (example)"');
    expect(elijah("de", true)).toContain('aria-label="Verifizierungszeichen (Beispiel)"');
    expect(elijah("ar", true)).toContain('aria-label="علامة التوثيق (مثال)"');
  });

  it("names a real one 'Verified creator' and, in Arabic, a verified account for every creator", () => {
    expect(elijah("en", false)).toContain('aria-label="Verified creator"');
    expect(elijah("ar", false)).toContain('aria-label="حساب موثّق"');
    expect(elijah("ar", false)).not.toContain("مبدعة");
  });
});

describe("handles on an Arabic page (audit item 63)", () => {
  it("keeps the @ of BUCHAN's handle in front and the business address in order, without invisible marks in his data", () => {
    const page = elijah("ar", true);
    expect(page).toContain('678 ألف متابع · <bdi dir="ltr">@buchan</bdi>');
    expect(page).toContain('<bdi dir="ltr">info@buchan-official.com</bdi>');
    const found = previewPage("elijahbuchan", "ar");
    const subtitles = (found?.page.blocks ?? []).flatMap((block) => (block.type === "link" && block.subtitle?.includes("@") ? [block.subtitle] : []));
    expect(subtitles.length).toBeGreaterThan(0);
    for (const subtitle of subtitles) expect(subtitle).not.toMatch(/[‎‏‪-‮⁦-⁩]/u);
  });
});
