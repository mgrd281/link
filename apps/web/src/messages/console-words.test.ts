import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { timeAgo } from "@/features/admin/format";

import ar from "./ar.json";
import de from "./de.json";
import en from "./en.json";

/*
 * The words of the programme phase "Before the bookings flag": the team's second step (`admin.mfa`, the team screen),
 * the owner's error panel (`admin.clientErrors`) and System card (`admin.overview.system`); and the team's bookings
 * (`admin.bookings`, plan B8). parity.test.ts holds the keys,
 * features/admin/arabic-bdi.test.ts the isolated Latin runs; this file holds what a reader would stumble over: counts,
 * a full stop behind "vor 5 Min.", names in quotes that no longer match the screen they name.
 */

const FILES = { de, en, ar } as const;
const LOCALES = ["de", "en", "ar"] as const;
const SCOPES = ["admin.mfa", "admin.clientErrors", "admin.overview.system", "admin.bookings"];
const NOW = Date.parse("2026-12-22T14:32:00Z");

function leaves(node: unknown, prefix: string, out = new Map<string, string>()): Map<string, string> {
  if (typeof node === "string") out.set(prefix, node);
  else if (node && typeof node === "object") for (const [key, value] of Object.entries(node)) leaves(value, prefix ? `${prefix}.${key}` : key, out);
  return out;
}
const flat = Object.fromEntries(LOCALES.map((locale) => [locale, leaves(FILES[locale], "")])) as Record<(typeof LOCALES)[number], Map<string, string>>;
const isNew = (key: string) => SCOPES.some((scope) => key.startsWith(`${scope}.`)) || /^admin\.team\.mfa|^admin\.activity\.actions\.(member|team)_mfa/.test(key);
const keys = [...flat.de.keys()].filter(isNew);
const word = (locale: (typeof LOCALES)[number], key: string) => flat[locale].get(key) ?? "";

/** Fills every argument: the numbers with `count`, `when` with what the console's own timeAgo says, the rest with "X". */
function say(locale: (typeof LOCALES)[number], key: string, values: Record<string, string | number> = {}): string {
  const message = word(locale, key);
  const all: Record<string, unknown> = { bdi: (chunks: string) => chunks };
  for (const [, name = ""] of message.matchAll(/\{\s*(\w+)\s*\}/g)) all[name] = "X";
  const errors: string[] = [];
  const t = createTranslator({ locale, messages: FILES[locale], onError: (error) => errors.push(error.message) }) as unknown as {
    markup(key: string, values: Record<string, unknown>): string;
  };
  const text = t.markup(key, { ...all, ...values });
  expect(errors, `${locale} ${key}`).toEqual([]);
  return text;
}

describe("the words of the second step, the error panel and the System card", () => {
  it("are there, with the same arguments in every language", () => {
    expect(keys.length).toBeGreaterThan(200);
    // The words a plural chooses between ("=0 {none}") are no arguments.
    const names = (message: string) =>
      [...new Set([...message.replace(/(=\d+|zero|one|two|few|many|other)\s*\{/g, "(").matchAll(/\{\s*(\w+)\s*[,}]/g)].map(([, name]) => name))].sort();
    for (const key of keys) for (const locale of ["en", "ar"] as const) expect(names(word(locale, key)), `${locale} ${key}`).toEqual(names(word("de", key)));
  });

  it.each(LOCALES)("%s: every count reads without a stray brace, tag or number sign", (locale) => {
    const counted = keys.filter((key) => /,\s*plural\s*,/.test(word(locale, key)));
    expect(counted.length).toBeGreaterThanOrEqual(9);
    for (const key of counted) {
      const counts = [...word(locale, key).matchAll(/\{\s*(\w+)\s*,\s*plural/g)].map(([, name = ""]) => name);
      for (const count of [0, 1, 2, 3, 10, 11, 21, 99, 100, 101, 103, 111, 1234]) {
        expect(say(locale, key, Object.fromEntries(counts.map((name) => [name, count]))), `${key} ${String(count)}`).toMatch(/^[^{}<>#]+$/);
      }
    }
  });

  it("give every Arabic count its five forms, and every form of its own reads right", () => {
    for (const key of keys.filter((entry) => /,\s*plural\s*,/.test(word("ar", entry)))) {
      for (const [, body = ""] of word("ar", key).matchAll(/,\s*plural\s*,((?:[^{}]|\{[^{}]*\})*)\}/g)) {
        for (const form of ["one", "two", "few", "many", "other"]) expect(body, `${key}: ${form}`).toMatch(new RegExp(`(^|\\s)${form}\\s*\\{`));
      }
    }
    const hits = (count: number) => say("ar", "admin.clientErrors.hits", { count });
    expect([1, 2, 3, 11, 100].map(hits)).toEqual(["مرة واحدة", "مرتان", "3 مرات", "11 مرة", "100 مرة"]);
    const look = (count: number) => say("ar", "admin.overview.system.summary.look", { count });
    expect([1, 2, 5, 12].map(look)).toEqual(["ملاحظة واحدة", "ملاحظتان", "5 ملاحظات", "12 ملاحظة"]);
    const act = (count: number) => say("ar", "admin.overview.system.summary.act", { count });
    expect([1, 2, 5, 12].map(act)).toEqual(["عطل واحد", "عطلان", "5 أعطال", "12 عطلًا"]);
  });

  it("promise no number of minutes for the e-mails of a mass cancellation: the job sends some hundred in five", () => {
    for (const locale of LOCALES) {
      for (const count of [1, 2, 400]) {
        const hint = say(locale, "admin.bookings.future.hint", { count });
        expect(hint, locale).not.toMatch(/fünf Minuten|five minutes|خمس دقائق|\d+ (Minuten|minutes|دقائق|دقيقة)/);
        expect(hint, locale).toMatch(/Bei vielen Buchungen dauert es länger|With many bookings it takes longer|إذا كانت الحجوزات كثيرة/);
      }
    }
  });

  it("name how many bookings a mass cancellation takes on its button, never one", () => {
    const buttons = (locale: (typeof LOCALES)[number], count: number) => [say(locale, "admin.bookings.future.confirm", { count }), say(locale, "admin.bookings.future.keep", { count })];
    expect([1, 3].map((count) => buttons("de", count))).toEqual([["1 Buchung absagen", "Nicht absagen"], ["3 Buchungen absagen", "Nicht absagen"]]);
    expect([1, 3].map((count) => buttons("en", count))).toEqual([["Cancel 1 booking", "Keep booking"], ["Cancel 3 bookings", "Keep bookings"]]);
    expect([1, 2, 3, 11, 100].map((count) => buttons("ar", count))).toEqual([
      ["إلغاء حجز واحد", "الإبقاء على الحجز"],
      ["إلغاء الحجزين", "الإبقاء على الحجزين"],
      ["إلغاء 3 حجوزات", "الإبقاء على الحجوزات"],
      ["إلغاء 11 حجزًا", "الإبقاء على الحجوزات"],
      ["إلغاء 100 حجز", "الإبقاء على الحجوزات"],
    ]);
  });

  it("say whether the creator heard of a mass cancellation, each time in words of its own, and what is left to do", () => {
    for (const locale of LOCALES) {
      const said = ["creatorMailed", "creatorNotMailed", "creatorUnclear"].map((key) => say(locale, `admin.bookings.future.${key}`));
      expect(new Set(said).size, locale).toBe(3);
      // One line under "3 künftige Buchungen abgesagt": a whole sentence with a full stop, for every count.
      for (const sentence of said) expect(sentence, locale).toMatch(/^\S.*\.$/);
    }
    // Only the one that did not go out leaves something to do.
    expect(say("de", "admin.bookings.future.creatorNotMailed")).toContain("Bitte schreib ihm selbst");
    expect(say("en", "admin.bookings.future.creatorNotMailed")).toContain("Please write to them yourself");
    expect(say("ar", "admin.bookings.future.creatorNotMailed")).toContain("يُرجى إبلاغه بنفسك");
  });

  it("tell the creator in the e-mail what the console counts: the same number in every language", () => {
    for (const locale of LOCALES) {
      for (const count of [1, 2, 3, 11, 100, 400]) {
        for (const key of ["subject", "what"]) {
          const sentence = say(locale, `email.bookingsCancelled.${key}`, { count, date: "–", page: "–" });
          expect(sentence, `${locale} ${key} ${String(count)}`).toMatch(/^[^{}<>#]+$/);
          // Arabic says one and two in words.
          if (locale !== "ar" || count > 2) expect(sentence, `${locale} ${key}`).toMatch(new RegExp(`(^|\\D)${String(count)}(\\D|$)`));
        }
      }
    }
  });

  it("call an e-mail whose fate nobody knows by one word, on its chip and in the figure", () => {
    for (const locale of LOCALES) expect(word(locale, "admin.bookings.health.unknown").toLowerCase(), locale).toContain(word(locale, "admin.bookings.mails.states.unknown").toLowerCase());
  });

  it("name what one hides: 'bis du diese Seite … ausblendest' reads as if it were the page", () => {
    expect(word("de", "admin.bookings.contact.note")).toContain(`oder die ${word("de", "admin.bookings.contact.title")} ausblendest`);
    expect(word("en", "admin.bookings.contact.note")).toContain("or hide the details");
    expect(word("ar", "admin.bookings.contact.note")).toContain(`أو تخفي ${word("ar", "admin.bookings.contact.title")}`);
  });

  it("count one waiting e-mail as one in German", () => {
    expect([1, 2].map((count) => say("de", "admin.overview.system.tiles.mailsQueued", { count }))).toEqual(["1 wartet", "2 warten"]);
  });

  it("name the last seven days, never 'in 7 days', which reads as a week from now", () => {
    expect(say("de", "admin.clientErrors.summary", { today: 1, week: 12 })).toBe("Heute 1 Fehler, in den letzten 7 Tagen 12 Fehler.");
    expect(say("de", "admin.clientErrors.summary", { today: 0, week: 0 })).toBe("Heute kein Fehler, in den letzten 7 Tagen keiner.");
    expect(say("en", "admin.clientErrors.summary", { today: 0, week: 1 })).toBe("No errors today, 1 error in the last 7 days.");
    expect(say("ar", "admin.clientErrors.summary", { today: 3, week: 11 })).toBe("اليوم 3 أخطاء، وفي آخر 7 أيام 11 خطأً.");
  });

  it("put no full stop behind a time that brings its own ('vor 5 Min.')", () => {
    const timed = keys.filter((key) => word("de", key).includes("{when}"));
    expect(timed.length).toBeGreaterThanOrEqual(6);
    for (const locale of LOCALES) {
      for (const key of timed) {
        for (const minutes of [0, 5, 90, 60 * 30, 60 * 24 * 20]) {
          const when = timeAgo(new Date(NOW - minutes * 60_000).toISOString(), NOW, locale);
          expect(say(locale, key, { when, count: 3 }), `${locale} ${key}`).not.toMatch(/\.\s*\./);
        }
      }
    }
  });

  it("quote names as the screen says them", () => {
    const quotes = { de: ["„", "“"], en: ["“", "”"], ar: ["«", "»"] } as const;
    for (const locale of LOCALES) {
      const [open, close] = quotes[locale];
      const quoted = (name: string) => `${open}${name}${close}`;
      expect(word(locale, "admin.mfa.code.lostBody"), locale).toContain(quoted(word(locale, "admin.team.title")));
      expect(word(locale, "admin.mfa.errors.off"), locale).toContain(quoted(word(locale, "admin.mfa.setup.later")));
      expect(word(locale, "admin.overview.system.problems.clientErrors.fix"), locale).toContain(quoted(word(locale, "admin.clientErrors.title")));
    }
  });

  it("say 'du' in German", () => {
    for (const key of keys) expect(word("de", key), key).not.toMatch(/\b(Ihnen|Ihr|Ihre[mnrs]?)\b/);
  });
});
