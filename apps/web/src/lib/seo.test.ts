import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { SITE_COUNTS } from "@/features/examples/looks";
import { SITE_PAGES } from "@/features/marketing/pages/site-pages";
import { formatEuro, PRICES } from "@/features/payments/prices";
import { sitePath } from "@/i18n/pathnames";
import { routing } from "@/i18n/routing";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { PAGE_DESCRIPTIONS, PAGE_DESCRIPTIONS_UNCOUNTED, pageDescription, PAID_PATHS, PUBLIC_PATHS, publicPaths, sitemapEntries, UNDER_REVIEW, type PublicPath } from "./seo";

const FILES = { de, en, ar } as const;
const base = new URL("https://linkyo.example");

describe("the sitemap", () => {
  const listed = PUBLIC_PATHS.filter((path) => !UNDER_REVIEW.includes(path));

  it("lists every public page in German, English and Arabic, each with its language versions", () => {
    const entries = sitemapEntries({ base, payments: false });
    expect(entries).toHaveLength(listed.length * routing.locales.length);
    for (const path of listed) {
      for (const locale of routing.locales) {
        const entry = entries.find((item) => item.url === new URL(`/${locale}${sitePath(locale, path)}`, base).toString());
        expect(entry, `${locale}${path}`).toBeDefined();
        const languages = entry?.alternates?.languages ?? {};
        for (const code of routing.locales) expect(languages[code as keyof typeof languages], `${locale}${path} → ${code}`).toBe(new URL(`/${code}${sitePath(code, path)}`, base).toString());
        expect(languages["x-default" as keyof typeof languages]).toBe(new URL(`/de${path}`, base).toString());
      }
    }
  });

  it("holds the website's own pages (help, contact, features, about, changelog), without the one under review", () => {
    const urls = sitemapEntries({ base, payments: false }).map((entry) => entry.url);
    for (const path of Object.values(SITE_PAGES).filter((page) => !UNDER_REVIEW.includes(page))) for (const locale of routing.locales) expect(urls).toContain(new URL(`/${locale}${sitePath(locale, path)}`, base).toString());
    expect(urls).toContain("https://linkyo.example/en/features");
    for (const locale of routing.locales) for (const path of UNDER_REVIEW) expect(urls).not.toContain(new URL(`/${locale}${sitePath(locale, path)}`, base).toString());
    expect(urls.filter((url) => /\/(?:en|ar)\/(?:funktionen|hilfe|kontakt|ueber-uns|sicherheit)$/.test(url))).toEqual([]);
  });

  it("lists the page service only where it can be booked (payments on)", () => {
    const off = sitemapEntries({ base, payments: false }).map((entry) => entry.url);
    const on = sitemapEntries({ base, payments: true }).map((entry) => entry.url);
    expect(off.some((url) => url.endsWith("/service"))).toBe(false);
    for (const locale of routing.locales) expect(on).toContain(new URL(`/${locale}/service`, base).toString());
    expect(publicPaths({ payments: true })).toEqual([...PUBLIC_PATHS, ...PAID_PATHS]);
  });

  it("lists no booking address: a creator's /termin and Linkyo's own are noindex, with bookings on as well (plan B8)", () => {
    for (const entry of sitemapEntries({ base, payments: true })) expect(entry.url).not.toMatch(/\/(termin|b)(\/|$)/);
  });

  it("gives the home page the highest priority", () => {
    const entries = sitemapEntries({ base, payments: false });
    expect(entries.filter((entry) => entry.priority === 1).map((entry) => new URL(entry.url).pathname).sort()).toEqual(["/ar", "/de", "/en"]);
  });
});

describe("meta descriptions", () => {
  const paths = publicPaths({ payments: true });

  /**
   * The cookie-free statistics, as each language names them: no description names them in a build that
   * counts no page. The help page's lists its answers, and the one on the statistics is there in both
   * states (it says when nothing is counted).
   */
  const STATISTICS = { de: /Analytics|Statistik/, en: /analytics|stats/i, ar: /إحصاء/ } as const;
  const TOPICS: ReadonlySet<PublicPath> = new Set<PublicPath>(["/hilfe"]);

  for (const locale of routing.locales) {
    for (const statistics of [true, false]) {
      it(`${locale}, ${statistics ? "pages counted" : "nothing counted"}: every public page has one of its own, and no two are the same`, () => {
        const t = createTranslator({
          locale,
          messages: FILES[locale],
          onError: (error) => {
            throw error;
          },
        });
        const price = (id: "service-start" | "service-premium") => formatEuro(PRICES[id].amountCents, locale);
        const values = { ...SITE_COUNTS, start: price("service-start"), premium: price("service-premium") };
        const described = new Map<string, PublicPath[]>();
        for (const path of paths) {
          const text = t(pageDescription(path, { statistics }) as never, values as never);
          expect(text.trim().length, `${path} has a description`).toBeGreaterThan(50);
          expect(text, `${path}: formatted`).not.toMatch(/[{}<>]/);
          if (!statistics && !TOPICS.has(path)) expect(text, `${path} names no statistics`).not.toMatch(STATISTICS[locale]);
          described.set(text, [...(described.get(text) ?? []), path]);
        }
        const duplicates = [...described.values()].filter((list) => list.length > 1);
        expect(duplicates).toEqual([]);
        // The site-wide default (the layout's) is no page's own description either.
        expect([...described.keys()]).not.toContain(t("meta.description"));
      });
    }
  }

  it("names manual publishing in no description: none follows its switch, so none may claim it (ADR 0098)", () => {
    const PUBLISHING = { de: /veröffentlich/i, en: /publish/i, ar: /النشر اليدوي|نشر التغييرات/ } as const;
    for (const locale of routing.locales) {
      const t = createTranslator({ locale, messages: FILES[locale] });
      for (const statistics of [true, false]) {
        for (const path of paths) {
          const key = pageDescription(path, { statistics });
          expect(t.raw(key as never) as string, `${locale}${path}`).not.toMatch(PUBLISHING[locale]);
        }
      }
    }
  });

  it("names a description for every public path, the paid one included", () => {
    expect(Object.keys(PAGE_DESCRIPTIONS).sort()).toEqual([...paths].sort());
  });

  it("a build that counts pages describes them with the statistics, one that does not without", () => {
    expect(pageDescription("/funktionen", { statistics: true })).toBe(PAGE_DESCRIPTIONS["/funktionen"]);
    expect(pageDescription("/funktionen", { statistics: false })).toBe("sitePages.features.meta.descriptionOff");
    expect(pageDescription("/changelog", { statistics: false })).toBe("sitePages.changelog.meta.descriptionOff");
    expect(pageDescription("/sicherheit", { statistics: false })).toBe("sitePages.security.meta.descriptionOff");
    expect(pageDescription("", { statistics: false })).toBe("marketing.real.metaDescription");
    expect(pageDescription("/hilfe", { statistics: false })).toBe(PAGE_DESCRIPTIONS["/hilfe"]);
    for (const [path, key] of Object.entries(PAGE_DESCRIPTIONS_UNCOUNTED)) expect(key, `${path}: a description of its own`).not.toBe(PAGE_DESCRIPTIONS[path as PublicPath]);
  });
});
