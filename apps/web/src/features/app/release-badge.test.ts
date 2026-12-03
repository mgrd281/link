import { readFileSync } from "node:fs";

import { RELEASE_COUNT_MAX_DAYS } from "@linkyo/blocks/release";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { releaseBadge, type ReleaseBadge } from "./release-badge";

/**
 * The Page list's badge for a release still to come (ADR 0099): the page's own day count (Berlin calendar days), in
 * the dashboard's words (`app.release`). The instant is 2 February 2027, 10:00 in Berlin.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const;
const MESSAGES = { de, en, ar };
const NOW = new Date("2027-02-02T09:00:00Z");
const ARABIC_INDIC = /[٠-٩۰-۹]/;

const badge = (releaseDate: string | undefined, locale: Locale = "de", now: Date = NOW) => releaseBadge(releaseDate, now, locale);

/** The badge's words as the row draws them: the visible short words (the date alone from 100 days out) and the spoken ones. */
function words(release: ReleaseBadge, locale: Locale): { shown: string; spoken: string } {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.release" });
  const count = { days: release.days, count: release.count };
  return release.phase === "later"
    ? { shown: release.date, spoken: t("badgeLater", { date: release.date }) }
    : { shown: t("badgeShort", count), spoken: t("badge", count) };
}

const shown = (releaseDate: string, locale: Locale) => {
  const release = badge(releaseDate, locale);
  if (!release) throw new Error(`no badge for ${releaseDate}`);
  return words(release, locale).shown;
};

describe("the release badge", () => {
  it("is not there without a date, for a date that is not a real day, or once the release is out", () => {
    for (const date of [undefined, "", "2027-02-30", "05.02.2027", "2027-2-5", "2027-02-05T00:00:00Z"]) expect(badge(date), String(date)).toBeNull();
    expect(badge("2027-02-01")).toBeNull();
    expect(badge("2026-12-24")).toBeNull();
  });

  it("knows release day, the day before, the counted days and the date alone from 100 days out", () => {
    expect(badge("2027-02-02")).toMatchObject({ phase: "today", days: 0, count: "0" });
    expect(badge("2027-02-03")).toMatchObject({ phase: "tomorrow", days: 1, count: "1" });
    expect(badge("2027-02-05")).toEqual({ phase: "soon", days: 3, count: "3", date: "5. Feb. 2027" });
    expect(badge("2027-05-12")).toMatchObject({ phase: "soon", days: RELEASE_COUNT_MAX_DAYS });
    expect(badge("2027-05-13")).toMatchObject({ phase: "later", days: 100 });
    expect(badge("2027-06-01")).toEqual({ phase: "later", days: 119, count: "119", date: "1. Juni 2027" });
    expect(badge("2027-06-01", "en")?.date).toBe("Jun 1, 2027");
    expect(badge("2027-06-01", "ar")?.date).toBe("1 يونيو 2027");
  });

  it("turns at midnight in Berlin, as the page does", () => {
    // 23:59:59 on 4 February in Berlin (UTC+1 in winter), then midnight.
    expect(badge("2027-02-05", "de", new Date("2027-02-04T22:59:59Z"))?.phase).toBe("tomorrow");
    expect(badge("2027-02-05", "de", new Date("2027-02-04T23:00:00Z"))?.phase).toBe("today");
    expect(badge("2027-02-05", "de", new Date("2027-02-05T23:00:00Z"))).toBeNull();
  });

  it("says it in short words in each language", () => {
    expect(["2027-02-02", "2027-02-03", "2027-02-05"].map((date) => shown(date, "de"))).toEqual(["Heute", "Morgen", "In 3 Tagen"]);
    expect(["2027-02-02", "2027-02-03", "2027-02-05"].map((date) => shown(date, "en"))).toEqual(["Today", "Tomorrow", "In 3 days"]);
    expect(["2027-02-02", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-12", "2027-02-13", "2027-05-12"].map((date) => shown(date, "ar"))).toEqual([
      "اليوم",
      "غدًا",
      "بعد يومين",
      "بعد 3 أيام",
      "بعد 10 أيام",
      "بعد 11 يومًا",
      "بعد 99 يومًا",
    ]);
    expect(shown("2027-06-01", "de")).toBe("1. Juni 2027");
  });

  it("says the whole sentence to screen readers", () => {
    const spoken = (releaseDate: string, locale: Locale) => {
      const release = badge(releaseDate, locale);
      return release ? words(release, locale).spoken : null;
    };
    expect(spoken("2027-02-02", "de")).toBe("Erscheint heute");
    expect(spoken("2027-02-03", "de")).toBe("Erscheint morgen");
    expect(spoken("2027-02-05", "de")).toBe("Erscheint in 3 Tagen");
    expect(spoken("2027-02-05", "en")).toBe("Out in 3 days");
    expect(spoken("2027-02-03", "en")).toBe("Out tomorrow");
    expect(spoken("2027-02-05", "ar")).toBe("يصدر بعد 3 أيام");
    expect(spoken("2027-06-01", "de")).toBe("Erscheint am 1. Juni 2027");
    expect(spoken("2027-06-01", "en")).toBe("Out on Jun 1, 2027");
    expect(spoken("2027-06-01", "ar")).toBe("يصدر في 1 يونيو 2027");
  });

  it("writes Arabic with Latin digits only", () => {
    for (const date of ["2027-02-02", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-12", "2027-02-13", "2027-05-12", "2027-05-13", "2027-06-01", "2028-12-31"]) {
      const release = badge(date, "ar");
      expect(release, date).not.toBeNull();
      if (!release) continue;
      const { shown: visible, spoken } = words(release, "ar");
      for (const text of [release.count, release.date, visible, spoken]) expect(text, date).not.toMatch(ARABIC_INDIC);
    }
  });
});

describe("the release badge's words in the catalogues", () => {
  const release = (locale: Locale) => (MESSAGES[locale].app as unknown as { release: Record<string, string> }).release;

  it("are the same keys in de, en and ar, and never print a count with #", () => {
    for (const locale of LOCALES) {
      expect(Object.keys(release(locale)).sort(), locale).toEqual(["badge", "badgeLater", "badgeShort"]);
      for (const [key, message] of Object.entries(release(locale))) expect(message, `${key} in ${locale}`).not.toContain("#");
    }
  });

  it("give the Arabic counts all six plural forms beside release day and the day before", () => {
    for (const key of ["badgeShort", "badge"]) {
      const message = release("ar")[key] ?? "";
      for (const form of ["=0", "=1", "zero", "one", "two", "few", "many", "other"]) expect(message, `${key}: ${form}`).toMatch(new RegExp(`[\\s,]${form}\\s*\\{`));
    }
    expect(JSON.stringify(release("ar"))).not.toMatch(ARABIC_INDIC);
  });
});

describe("where the dashboard reads the release rule", () => {
  const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
  const imports = (file: string) => [...source(file).matchAll(/^import\s[^;]*?from\s+"([^"]+)";/gms)].map(([, from]) => from);

  it("takes the day rule from its own subpath, never from the blocks index (the dashboard's first load stays as it is)", () => {
    expect(imports("./release-badge.ts").sort()).toEqual(["@/features/directions/poster/release", "@linkyo/blocks/release"]);
    expect(source("./block-form.tsx")).toMatch(/^import \{ releaseDaysLeft \} from "@linkyo\/blocks\/release";$/m);
    expect(source("./editor-screen.tsx")).toMatch(/^import \{ releaseBadge \} from "\.\/release-badge";$/m);
    for (const file of ["./block-form.tsx", "./editor-screen.tsx"]) {
      const index = /^import [^;]*? from "@linkyo\/blocks";$/ms.exec(source(file))?.[0] ?? "";
      expect(index, file).not.toMatch(/release|RELEASE/);
    }
  });

  it("stacks the music sheet's kind and date, without a grid of two columns", () => {
    const form = source("./block-form.tsx");
    const music = form.slice(form.indexOf('case "music"'), form.indexOf('case "events"'));
    expect(music).toContain('t("releaseDate")');
    expect(music).not.toContain("grid-cols-2");
  });
});
