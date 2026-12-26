import { describe, expect, it, vi } from "vitest";

import { canonicalKitUrl, canonicalLanguageUrl, canonicalPageUrl, canonicalProjectUrl } from "@/features/custom-domains/page-address";
import type { Locale } from "@/i18n/routing";

import { creatorAlternates, missingLanguage, reportAddress, type CreatorView } from "./page-language";
import type { PublicPage } from "./public-page";

// The page's reads and the footer's words are not needed here: the addresses are pure.
vi.mock("./public-page", () => ({ loadPublicPage: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }));

const DOMAIN = "www.mila-musik.de";

/** A view of mila's page: in `languages` (its main one first), shown in `language`, at that language's address when `fixed`. */
const view = (domain: string | null, languages: Locale[], language: Locale, fixed: boolean) =>
  ({ username: "mila", found: { domain } as PublicPage, languages, language, fixed }) satisfies Pick<CreatorView, "username" | "found" | "language" | "languages" | "fixed">;

describe("an address nobody has", () => {
  it("speaks the language the address names, else German, also for a name that cannot be one", () => {
    expect(missingLanguage("nope~ar")).toBe("ar");
    expect(missingLanguage("nope~en")).toBe("en");
    for (const key of ["nope", "nope~~en-ar", "nope~fr", "%", "a~en"]) expect(missingLanguage(key), key).toBe("de");
  });
});

describe("a page's canonical and hreflang addresses (ADR 0124) on the origin of its canonical (ADR 0125)", () => {
  it("names the creator's own domain while it is the page's address: /<locale> there, the plain address as x-default", () => {
    expect(creatorAlternates(view(DOMAIN, ["de", "en", "ar"], "en", true))).toEqual({
      canonical: "https://www.mila-musik.de/en",
      languages: { de: "https://www.mila-musik.de/de", en: "https://www.mila-musik.de/en", ar: "https://www.mila-musik.de/ar", "x-default": "https://www.mila-musik.de" },
    });
    expect(creatorAlternates(view(DOMAIN, ["de", "en"], "en", false), "/hafenlicht")).toEqual({
      canonical: "https://www.mila-musik.de/hafenlicht",
      languages: { de: "https://www.mila-musik.de/de/hafenlicht", en: "https://www.mila-musik.de/en/hafenlicht", "x-default": "https://www.mila-musik.de/hafenlicht" },
    });
    expect(creatorAlternates(view(DOMAIN, ["de", "ar"], "ar", true), "/media-kit").canonical).toBe("https://www.mila-musik.de/ar/media-kit");
  });

  it("names linkyo.app otherwise: /<locale>/<username> there, the plain address as x-default", () => {
    expect(creatorAlternates(view(null, ["de", "en"], "en", true), "/hafenlicht")).toEqual({
      canonical: "https://linkyo.app/en/mila/hafenlicht",
      languages: { de: "https://linkyo.app/de/mila/hafenlicht", en: "https://linkyo.app/en/mila/hafenlicht", "x-default": "https://linkyo.app/mila/hafenlicht" },
    });
    expect(creatorAlternates(view(null, ["de", "en"], "de", false)).canonical).toBe("https://linkyo.app/mila");
  });

  it("keeps the one address of a page in one language, as custom domains name it", () => {
    expect(creatorAlternates(view(DOMAIN, ["de"], "de", false))).toEqual({ canonical: canonicalPageUrl("mila", DOMAIN) });
    expect(creatorAlternates(view(DOMAIN, ["de"], "de", false), "/hafenlicht")).toEqual({ canonical: canonicalProjectUrl("mila", "hafenlicht", DOMAIN) });
    expect(creatorAlternates(view(DOMAIN, ["de"], "de", false), "/media-kit")).toEqual({ canonical: canonicalKitUrl("mila", DOMAIN) });
    expect(creatorAlternates(view(null, ["de"], "de", false))).toEqual({ canonical: canonicalPageUrl("mila", null) });
    expect(canonicalLanguageUrl("mila", null, "/hafenlicht", null)).toBe(canonicalProjectUrl("mila", "hafenlicht", null));
  });

  it("gives the report form the page on linkyo.app, in the language shown, whatever its domain", () => {
    expect(reportAddress(view(DOMAIN, ["de", "en"], "en", true), "/hafenlicht")).toBe("https://linkyo.app/en/mila/hafenlicht");
    expect(reportAddress(view(DOMAIN, ["de", "en"], "en", false))).toBe("https://linkyo.app/mila");
  });
});
