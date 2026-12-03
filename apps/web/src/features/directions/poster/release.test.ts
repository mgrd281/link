import { readFileSync } from "node:fs";

import { platformSchema, type BlockOf } from "@linkyo/blocks";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { platformName } from "../shared/platforms";
import { platformLabel, releaseDateText, releaseLocale, releaseStatus, type Say } from "./release";

/**
 * A release's status words (ADR 0099), as cards.tsx draws them on the server: through the real catalogues and the
 * creator namespace, at one fixed instant. The page's day is Berlin's: 2 February 2027.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const;
const MESSAGES = { de, en, ar };
const NOW = new Date("2027-02-02T09:00:00Z");
const ARABIC_INDIC = /[٠-٩۰-۹]/;

/** A translator over `creator`, the way the renderer builds one from useTranslations("creator"). */
const sayIn = (locale: Locale): Say => {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "creator" });
  return (key, values) => t(key as never, values as never);
};

type Release = Pick<BlockOf<"music">, "releaseDate" | "presave">;
const status = (release: Release, locale: Locale = "de", now: Date = NOW) => releaseStatus(release, now, locale, sayIn(locale));
const text = (releaseDate: string, locale: Locale = "de") => status({ releaseDate }, locale)?.text;

describe("release status words", () => {
  it("count the days to a release in each language", () => {
    expect(text("2027-02-05", "de")).toBe("Erscheint am 5. Feb. · noch 3 Tage");
    expect(text("2027-02-05", "en")).toBe("Out on Feb 5 · 3 days to go");
    expect(text("2027-02-05", "ar")).toBe("الإصدار في 5 فبراير · بعد 3 أيام");
    expect(text("2027-02-04", "de")).toBe("Erscheint am 4. Feb. · noch 2 Tage");
    expect(text("2027-02-04", "en")).toBe("Out on Feb 4 · 2 days to go");
  });

  it("give Arabic counts their own forms, with Latin digits", () => {
    expect(text("2027-02-04", "ar")).toBe("الإصدار في 4 فبراير · بعد يومين");
    expect(text("2027-02-12", "ar")).toBe("الإصدار في 12 فبراير · بعد 10 أيام");
    expect(text("2027-02-13", "ar")).toBe("الإصدار في 13 فبراير · بعد 11 يومًا");
    expect(text("2027-05-12", "ar")).toBe("الإصدار في 12 مايو · بعد 99 يومًا");
    for (const date of ["2027-02-02", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-12", "2027-02-13", "2027-05-12", "2027-06-01"]) {
      const words = text(date, "ar");
      expect(words, date).toBeTruthy();
      expect(words, date).not.toMatch(ARABIC_INDIC);
    }
  });

  it("say release day, the day before, and only the date (with its year) from 100 days out", () => {
    expect(text("2027-02-02")).toBe("Ab heute erhältlich");
    expect(text("2027-02-03")).toBe("Erscheint morgen");
    expect(text("2027-02-02", "en")).toBe("Out today");
    expect(text("2027-02-03", "en")).toBe("Out tomorrow");
    expect(text("2027-02-02", "ar")).toBe("متاح اليوم");
    expect(text("2027-02-03", "ar")).toBe("الإصدار غدًا");
    // 2 February + 99 days is 12 May, still counted; 1 June is 119 days out.
    expect(text("2027-05-12")).toBe("Erscheint am 12. Mai · noch 99 Tage");
    expect(text("2027-05-13")).toBe("Erscheint am 13. Mai 2027");
    expect(text("2027-06-01")).toBe("Erscheint am 1. Juni 2027");
    expect(text("2027-06-01", "en")).toBe("Out on Jun 1, 2027");
    expect(text("2027-06-01", "ar")).toBe("الإصدار في 1 يونيو 2027");
    for (const locale of LOCALES) expect(text("2027-06-01", locale), locale).toContain("2027");
  });

  it("follow Berlin's day: the count turns at midnight there, not in UTC", () => {
    expect(status({ releaseDate: "2027-02-05" }, "de", new Date("2027-02-04T22:59:59Z"))?.phase).toBe("tomorrow");
    expect(status({ releaseDate: "2027-02-05" }, "de", new Date("2027-02-04T23:00:00Z"))?.text).toBe("Ab heute erhältlich");
  });

  it("say nothing of their own once a release is out, without a date or for a date that is not a day", () => {
    for (const releaseDate of ["2027-02-01", "2026-11-14", undefined, "2027-02-30", "05.02.2027", ""]) {
      for (const locale of LOCALES) expect(status({ releaseDate }, locale), `${String(releaseDate)} in ${locale}`).toBeNull();
    }
  });

  it("carry the phase and the stored day for <time dateTime>", () => {
    expect(status({ releaseDate: "2027-02-02" })).toMatchObject({ phase: "today", dateTime: "2027-02-02" });
    expect(status({ releaseDate: "2027-02-03" })).toMatchObject({ phase: "tomorrow", dateTime: "2027-02-03" });
    expect(status({ releaseDate: "2027-02-05" })).toMatchObject({ phase: "soon", dateTime: "2027-02-05" });
    expect(status({ releaseDate: "2027-06-01" })).toMatchObject({ phase: "later", dateTime: "2027-06-01" });
  });

  it("pass the date, the plural's number and the count written with the page's digits", () => {
    const calls: [string, unknown][] = [];
    const spy: Say = (key, values) => {
      calls.push([key, values]);
      return key;
    };
    releaseStatus({ releaseDate: "2027-02-05" }, NOW, "ar", spy);
    releaseStatus({ releaseDate: "2027-06-01" }, NOW, "en", spy);
    releaseStatus({ releaseDate: "2027-02-03" }, NOW, "de", spy);
    releaseStatus({ releaseDate: "2027-02-02" }, NOW, "de", spy);
    expect(calls).toEqual([
      ["release.soon", { date: "5 فبراير", days: 3, count: "3" }],
      ["release.later", { date: "Jun 1, 2027" }],
      ["release.tomorrow", undefined],
      ["release.today", undefined],
    ]);
  });

  it("turn pre-save on only for an upcoming release whose creator switched it on", () => {
    for (const releaseDate of ["2027-02-03", "2027-02-05", "2027-06-01"]) {
      expect(status({ releaseDate, presave: true })?.presave, releaseDate).toBe(true);
      expect(status({ releaseDate })?.presave, releaseDate).toBe(false);
      expect(status({ releaseDate, presave: false })?.presave, releaseDate).toBe(false);
    }
    // On release day the links are where to listen.
    expect(status({ releaseDate: "2027-02-02", presave: true })?.presave).toBe(false);
    // After it, and without a date, the switch changes nothing: no status at all.
    expect(status({ releaseDate: "2027-02-01", presave: true })).toBeNull();
    expect(status({ presave: true })).toBeNull();
  });
});

describe("platform button names", () => {
  it("name a pre-save link and a listening link by the platform's visible name", () => {
    const say = sayIn("de");
    expect(platformLabel("spotify", true, say)).toBe("Auf Spotify vorab speichern");
    expect(platformLabel("website", true, say)).toBe("Auf Website vorab speichern");
    expect(platformLabel("spotify", false, say)).toBe("Auf Spotify anhören");
    expect(platformLabel("spotify", true, sayIn("en"))).toBe("Pre-save on Spotify");
    expect(platformLabel("spotify", false, sayIn("en"))).toBe("Listen on Spotify");
    expect(platformLabel("spotify", true, sayIn("ar"))).toBe("احفظه مسبقًا على Spotify");
  });

  it("always contain the button's visible text, for every platform in every language (Label in Name)", () => {
    for (const locale of LOCALES) {
      const say = sayIn(locale);
      for (const platform of platformSchema.options) {
        for (const presave of [true, false]) expect(platformLabel(platform, presave, say), `${platform} ${String(presave)} in ${locale}`).toContain(platformName(platform));
      }
    }
  });
});

describe("release dates", () => {
  it("are calendar days in the page's language, Arabic with Latin digits", () => {
    expect(releaseLocale("ar")).toBe("ar-u-nu-latn");
    expect(releaseLocale("de")).toBe("de");
    expect(releaseLocale("en")).toBe("en");
    expect(releaseDateText("2027-02-05", "de", false)).toBe("5. Feb.");
    expect(releaseDateText("2028-02-05", "de", true)).toBe("5. Feb. 2028");
    expect(releaseDateText("2028-02-05", "en", true)).toBe("Feb 5, 2028");
    expect(releaseDateText("2028-02-05", "ar", true)).toBe("5 فبراير 2028");
    // The first and the last day of a year stay where they are, whatever the zone of the machine.
    expect(releaseDateText("2027-01-01", "en", true)).toBe("Jan 1, 2027");
    expect(releaseDateText("2027-12-31", "en", true)).toBe("Dec 31, 2027");
  });
});

describe("release words in the catalogues", () => {
  const KEYS = ["soon", "later", "tomorrow", "today", "presaveOn", "choosePresave"];
  const words = (locale: Locale) => (MESSAGES[locale].creator as unknown as { release: Record<string, string> }).release;

  it("are the same keys in de, en and ar, and never print a count with #", () => {
    for (const locale of LOCALES) {
      expect(Object.keys(words(locale)).sort(), locale).toEqual([...KEYS].sort());
      for (const [key, message] of Object.entries(words(locale))) expect(message, `${key} in ${locale}`).not.toContain("#");
    }
  });

  it("give the Arabic count all six plural forms, with Latin digits", () => {
    const message = words("ar").soon ?? "";
    for (const form of ["zero", "one", "two", "few", "many", "other"]) expect(message, form).toMatch(new RegExp(`[\\s,]${form}\\s*\\{`));
    expect(JSON.stringify(words("ar"))).not.toMatch(ARABIC_INDIC);
  });

  it("ask where to pre-save in each language", () => {
    for (const [locale, expected] of [
      ["de", "Wo möchtest du vorab speichern?"],
      ["en", "Where do you want to pre-save?"],
      ["ar", "أين تريد حفظه مسبقًا؟"],
    ] as const) {
      expect(sayIn(locale)("release.choosePresave"), locale).toBe(expected);
    }
  });
});

describe("the release helper module", () => {
  it("is server-safe: no client marker, no React, and only the release rule, the block types and platform names", () => {
    const source = readFileSync(new URL("./release.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*["']use client["']/m);
    const imports = [...source.matchAll(/^import\s[^;]*?from\s+"([^"]+)";/gms)].map(([, from]) => from);
    expect(imports.sort()).toEqual(["../shared/platforms", "@linkyo/blocks", "@linkyo/blocks/release"]);
    // The block types come in as types only, so the schemas (Zod) never load with it.
    expect(source).toMatch(/^import type \{[^}]*\} from "@linkyo\/blocks";$/m);
  });
});
