import { createTranslator } from "next-intl";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { FEED_KEYS, feedLabel, feedText, isolated, refusalKey, retryHelps, sampleNames, waitMinutes, type FeedTranslator } from "./feed-messages";

/**
 * Tour dates' words (ADR 0104, spec §8, §10.1): every `app.feeds` message formats in all three languages for the counts
 * Arabic tells apart, never writes the provider's name in, and keeps every artist and provider name isolated, as
 * `<bdi>` in visible text and between U+2068 and U+2069 in strings.
 */

const CATALOGUES = { de, en, ar } as const;
const NAME = "Blink-182";
const PROVIDER = "Ticketmaster";
const COUNTS = [0, 1, 2, 3, 11, 100] as const;
const FSI = "⁨";
const PDI = "⁩";

function translator(locale: keyof typeof CATALOGUES, errors: string[]): FeedTranslator {
  return createTranslator({
    locale,
    messages: CATALOGUES[locale],
    namespace: "app.feeds",
    onError: (error) => errors.push(`${error.code}: ${error.message}`),
  });
}

const values = (count: number) =>
  ({ provider: "ticketmaster", name: NAME, count, total: count, max: count, minutes: count, days: count, when: "قبل ساعتين", date: "3 ديسمبر", names: "X" }) as const;

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

/** The markup with every <bdi>…</bdi> taken out: what is left must name no one. */
const outsideBdi = (markup: string): string => markup.replace(/<bdi>[^<]*<\/bdi>/g, "");

describe("app.feeds", () => {
  it("has exactly the keys of spec §8.1, in every language", () => {
    for (const locale of ["de", "en", "ar"] as const) expect(Object.keys(CATALOGUES[locale].app.feeds), locale).toEqual([...FEED_KEYS]);
  });

  it("never writes a provider's name in: it takes {provider}", () => {
    for (const locale of ["de", "en", "ar"] as const)
      for (const [key, message] of Object.entries(CATALOGUES[locale].app.feeds)) expect(message, `${locale} ${key}`).not.toMatch(/ticketmaster|eventim|bandsintown/i);
  });

  it("puts every {name} and {provider} inside <bdi> in the catalogue", () => {
    for (const locale of ["de", "en", "ar"] as const)
      for (const [key, message] of Object.entries(CATALOGUES[locale].app.feeds)) {
        const all = [...message.matchAll(/\{(name|provider)\}/g)].length;
        const wrapped = [...message.matchAll(/<bdi>\{(name|provider)\}<\/bdi>/g)].length;
        expect(wrapped, `${locale} ${key}`).toBe(all);
      }
  });

  it("gives every Arabic count all six forms, and =0 wherever German and English have it", () => {
    let plurals = 0;
    for (const [key, message] of Object.entries(ar.app.feeds)) {
      const counts = [...message.matchAll(/\{\s*(\w+)\s*,\s*plural\b/g)].map(([, name]) => name);
      expect(counts.length, key).toBe([...de.app.feeds[key as keyof typeof de.app.feeds].matchAll(/\{\s*\w+\s*,\s*plural\b/g)].length);
      plurals += counts.length;
      // Each plural of the message, cut at the next one.
      for (const part of message.split(/(?=\{\s*\w+\s*,\s*plural\b)/).filter((piece) => /^\{\s*\w+\s*,\s*plural\b/.test(piece)))
        for (const form of ["zero", "one", "two", "few", "many", "other"]) expect(part, `${key}: ${form}`).toMatch(new RegExp(`[\\s,]${form}\\s*\\{`));
      const germanZero = de.app.feeds[key as keyof typeof de.app.feeds].includes("=0 {");
      expect(message.includes("=0 {"), `${key}: =0`).toBe(germanZero);
      expect(en.app.feeds[key as keyof typeof en.app.feeds].includes("=0 {"), `${key}: =0 in en`).toBe(germanZero);
    }
    expect(plurals).toBe(16);
  });

  for (const locale of ["ar", "de", "en"] as const) {
    it(`renders every key in ${locale} for the counts ${COUNTS.join(", ")}: no ICU error, names only inside <bdi>`, () => {
      const errors: string[] = [];
      const t = translator(locale, errors);
      for (const key of FEED_KEYS)
        for (const count of COUNTS) {
          const markup = html(feedText(t, key, values(count)));
          expect(markup.trim().length, `${key} ${String(count)}`).toBeGreaterThan(0);
          expect(markup, `${key} ${String(count)}`).not.toMatch(/[{}]/);
          const outside = outsideBdi(markup);
          expect(outside, `${key} ${String(count)}`).not.toContain(NAME);
          expect(outside, `${key} ${String(count)}`).not.toContain(PROVIDER);
        }
      expect(errors).toEqual([]);
    });
  }

  it("names the artist and the provider in its Arabic sentences where the message says so", () => {
    const t = translator("ar", []);
    expect(html(feedText(t, "gone", values(1)))).toBe(`لم يعد <bdi>${PROVIDER}</bdi> يعرف <bdi>${NAME}</bdi>. ابحث عن الفنان من جديد أو افصل الربط.`);
    expect(html(feedText(t, "count", values(11)))).toBe("11 موعدًا");
    expect(html(feedText(t, "count", values(3)))).toBe("3 مواعيد");
    expect(html(feedText(t, "count", values(100)))).toBe("100 موعد");
    expect(html(feedText(t, "count", values(0)))).toBe("لا مواعيد قادمة");
  });

  it("says how many shows are new in how many days, without naming the provider", () => {
    const say = (locale: "ar" | "de" | "en", key: "freshCount" | "freshArrived", count: number) => html(feedText(translator(locale, []), key, { provider: "ticketmaster", count, days: 7 }));
    expect(say("de", "freshCount", 1)).toBe("Ein neuer Termin in den letzten 7 Tagen");
    expect(say("de", "freshCount", 3)).toBe("3 neue Termine in den letzten 7 Tagen");
    expect(say("en", "freshCount", 2)).toBe("2 new dates in the last 7 days");
    expect(say("ar", "freshCount", 1)).toBe("موعد جديد واحد خلال آخر 7 أيام");
    expect(say("de", "freshArrived", 1)).toBe("Ein Termin ist neu.");
    expect(say("en", "freshArrived", 4)).toBe("4 dates are new.");
    expect(say("ar", "freshArrived", 2)).toBe("موعدان جديدان.");
  });

  it("isolates names with U+2068 … U+2069 in the strings of connectName, disconnectName and connected", () => {
    for (const locale of ["ar", "de", "en"] as const) {
      const errors: string[] = [];
      const t = translator(locale, errors);
      for (const count of COUNTS) {
        for (const key of ["connectName", "disconnectName", "connected"] as const) {
          const label = feedLabel(t, key, values(count));
          expect(label, `${locale} ${key}`).toContain(`${FSI}${NAME}${PDI}`);
          expect(label, `${locale} ${key}`).not.toMatch(/<|>/);
          // Every name is isolated: none stands outside a pair.
          expect(label.replaceAll(`${FSI}${NAME}${PDI}`, "").replaceAll(`${FSI}${PROVIDER}${PDI}`, ""), `${locale} ${key}`).not.toMatch(new RegExp(`${NAME}|${PROVIDER}`));
        }
        // From one date on, the provider is named too, isolated as well.
        if (count > 0) expect(feedLabel(t, "connected", values(count)), locale).toContain(`${FSI}${PROVIDER}${PDI}`);
      }
      expect(errors).toEqual([]);
    }
  });

  it("starts the connect and disconnect buttons' names with their visible words (WCAG 2.5.3)", () => {
    for (const locale of ["ar", "de", "en"] as const) {
      const t = translator(locale, []);
      expect(feedLabel(t, "connectName", values(1)).startsWith(html(feedText(t, "connect", values(1))))).toBe(true);
      expect(feedLabel(t, "disconnectName", values(1)).startsWith(html(feedText(t, "disconnect", values(1))))).toBe(true);
    }
  });
});

describe("the small helpers", () => {
  it("joins the sample artists in the dashboard's language, each isolated", () => {
    expect(sampleNames(["Nachtfalter", "Mira Sonnfeld", "Kollektiv Ostwind"], "de")).toBe(
      `${isolated("Nachtfalter")}, ${isolated("Mira Sonnfeld")} und ${isolated("Kollektiv Ostwind")}`,
    );
    expect(sampleNames(["A", "B"], "en")).toBe(`${isolated("A")} and ${isolated("B")}`);
    expect(sampleNames(["A", "B"], "ar")).toContain(isolated("A"));
  });

  it("says every refusal with a message of its own, offering a retry only where one helps", () => {
    expect(refusalKey("invalid")).toBe("noResults");
    for (const error of ["invalidLink", "rateLimited", "accountQuota", "quota", "notFound", "tooMany", "tooSoon", "unavailable"] as const) expect(refusalKey(error)).toBe(error);
    for (const error of ["unauthorized", "busy", "inactive", "failed"] as const) expect(refusalKey(error)).toBe("failed");
    expect(FEED_KEYS.filter(retryHelps)).toEqual(["failed", "rateLimited"]);
  });

  it("waits at least a minute, rounded up", () => {
    expect(waitMinutes(undefined)).toBe(1);
    expect(waitMinutes(5)).toBe(1);
    expect(waitMinutes(61)).toBe(2);
    expect(waitMinutes(300)).toBe(5);
  });
});
