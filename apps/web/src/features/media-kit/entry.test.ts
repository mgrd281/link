import type { Page } from "@linkyo/blocks";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { kitFooterLink } from "./entry";

const MESSAGES = { de, en, ar } as const;

// The words as the server would read them, from the real message files.
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: keyof typeof MESSAGES; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "mediaKit" })),
}));

function elijah(locale: "de" | "en" | "ar"): Page {
  const found = previewPage("elijahbuchan", locale);
  if (!found) throw new Error(`no ${locale} page`);
  return found.page;
}

/** Elijah's page with its kit changed. */
const withKit = (page: Page, kit: Page["profile"]["mediaKit"]): Page => ({ ...page, profile: { ...page.profile, mediaKit: kit } });

describe("the way into the media kit from the page (ADR 0095)", () => {
  it("leads to the kit beside the page, in the page's language", async () => {
    expect(await kitFooterLink({ page: elijah("en"), base: "/en/p/elijahbuchan", locale: "en" })).toEqual({ href: "/en/p/elijahbuchan/media-kit", label: "Media kit for brands" });
    expect(await kitFooterLink({ page: elijah("de"), base: "/de/p/elijahbuchan", locale: "de" })).toEqual({ href: "/de/p/elijahbuchan/media-kit", label: "Media-Kit für Marken" });
    expect(await kitFooterLink({ page: elijah("ar"), base: "/ar/p/elijahbuchan", locale: "ar" })).toEqual({ href: "/ar/p/elijahbuchan/media-kit", label: ar.mediaKit.footerLink });
    // A real creator's page: /<username>/media-kit on the creator domain.
    expect((await kitFooterLink({ page: elijah("en"), base: "/elijahbuchan", locale: "en" }))?.href).toBe("/elijahbuchan/media-kit");
  });

  it("is not there while the kit is off, never made, on a paused page, or when its owner leaves the link out", async () => {
    const page = elijah("en");
    const kit = page.profile.mediaKit ?? {};
    const off = [
      withKit(page, undefined),
      withKit(page, { ...kit, on: false }),
      withKit(page, { ...kit, on: undefined }),
      withKit(page, { ...kit, footerLink: false }),
      { ...page, profile: { ...page.profile, visibility: { paused: true } } },
    ];
    for (const shown of off) expect(await kitFooterLink({ page: shown, base: "/elijahbuchan", locale: "en" })).toBeUndefined();
    // Kept by default and when said so.
    expect(await kitFooterLink({ page: withKit(page, { ...kit, footerLink: true }), base: "/elijahbuchan", locale: "en" })).toBeDefined();
  });
});
