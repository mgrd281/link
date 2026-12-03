import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { eventEnded, firstOpenDay } from "@linkyo/blocks/events";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { posterSamplePage } from "@/features/directions/poster/sample";
import { longListsSample } from "@/features/directions/poster/sample-long-lists";
import { samplePage } from "@/features/directions/shared/sample";
import { PREVIEWS, previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { EXAMPLES } from "./catalog";
import { addDays, addMonths, rollShows, unitsToRoll } from "./rolling-dates";

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const;
const MESSAGES = { de, en, ar };

/** The `now` of the markup golden (markup-golden.test.ts): no example has a past show yet. */
const GOLDEN_NOW = new Date("2026-11-30T12:00:00Z");

/** The /directions sample as loadSamplePage builds it, before rolling: plain (Gallery, Stage, Mosaic) or Poster. */
function directionsSample(locale: Locale, poster: boolean): Page {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "sampleContent" });
  const translate = (key: string) => t(key as never);
  const page = samplePage(locale, translate);
  return poster ? posterSamplePage(page, translate) : page;
}

const eventsOf = (page: Page): BlockOf<"events">[] => page.blocks.filter((block): block is BlockOf<"events"> => block.type === "events");
const datesOf = (page: Page): string[] => eventsOf(page).flatMap((block) => block.items.map((item) => item.date));
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

function example(slug: string): Page {
  const page = EXAMPLES[slug];
  if (!page) throw new Error(`No example ${slug}`);
  return page;
}

describe("addMonths", () => {
  it("keeps the day of the month, or takes the month's last day", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2027-01-31", 2)).toBe("2027-03-31");
    expect(addMonths("2027-03-31", 1)).toBe("2027-04-30");
    expect(addMonths("2026-11-28", 1)).toBe("2026-12-28");
    expect(addMonths("2026-12-05", 0)).toBe("2026-12-05");
  });

  it("wraps the year, forwards and backwards", () => {
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2026-12-05", 12)).toBe("2027-12-05");
    expect(addMonths("2026-12-05", 25)).toBe("2029-01-05");
    expect(addMonths("2027-01-15", -1)).toBe("2026-12-15");
  });

  it("returns anything that is not a real day as it is", () => {
    for (const day of ["", "2027-02-30", "2027-5-1", "x"]) expect(addMonths(day, 1)).toBe(day);
  });
});

describe("addDays", () => {
  it("crosses a month end and a year end", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-12-29", 7)).toBe("2027-01-05");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("returns anything that is not a real day as it is", () => {
    for (const day of ["", "2027-02-30", "2027-5-1", "x"]) expect(addDays(day, 7)).toBe(day);
  });
});

describe("unitsToRoll", () => {
  it("is 0 when nothing ended", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    expect(unitsToRoll(["2026-12-05", "2027-01-16"], now, "week")).toBe(0);
    expect(unitsToRoll(["2026-12-05", "2027-01-16"], now, "month")).toBe(0);
    expect(unitsToRoll([], now, "week")).toBe(0);
    expect(unitsToRoll(["", "2027-02-30"], now, "month")).toBe(0);
    // Every example is current at the golden's `now`.
    for (const [slug, page] of Object.entries(EXAMPLES)) expect(unitsToRoll(datesOf(page), GOLDEN_NOW, "week"), slug).toBe(0);
  });

  it("months: 1 for the Poster sample at 2026-12-02T10:00Z (its 28 November radio session has ended)", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    for (const locale of LOCALES) {
      const dates = datesOf(directionsSample(locale, true));
      expect(dates[0]).toBe("2026-11-28");
      expect(unitsToRoll(dates, now, "month"), locale).toBe(1);
    }
  });

  it("weeks: 1 for rina-vex at 2026-12-02T13:00Z (2026-12-01 → 2026-12-08, still a Tuesday)", () => {
    const dates = datesOf(example("rina-vex"));
    expect(dates[0]).toBe("2026-12-01");
    expect(unitsToRoll(dates, new Date("2026-12-02T13:00:00Z"), "week")).toBe(1);
    // A minute before its day is over everywhere, the show is still on.
    expect(unitsToRoll(dates, new Date("2026-12-02T11:59:00Z"), "week")).toBe(0);
    expect(addDays("2026-12-01", 7)).toBe("2026-12-08");
    expect(weekday("2026-12-08")).toBe(weekday("2026-12-01"));
  });

  it("is the smallest number of units, in both units", () => {
    const earliest = ["2027-01-31", "2026-12-01", "2027-03-15"];
    for (let hours = 0; hours < 24 * 500; hours += 7) {
      const now = new Date(Date.UTC(2026, 11, 1) + hours * 3_600_000);
      const open = firstOpenDay(now);
      for (const day of earliest) {
        const weeks = unitsToRoll([day, "2028-06-01"], now, "week");
        const months = unitsToRoll([day, "2028-06-01"], now, "month");
        expect(addDays(day, 7 * weeks) >= open).toBe(true);
        expect(addMonths(day, months) >= open).toBe(true);
        if (weeks > 0) expect(addDays(day, 7 * (weeks - 1)) < open).toBe(true);
        if (months > 0) expect(addMonths(day, months - 1) < open).toBe(true);
        expect(eventEnded({ date: addDays(day, 7 * weeks) }, now)).toBe(false);
        expect(eventEnded({ date: addMonths(day, months) }, now)).toBe(false);
      }
    }
  });
});

describe("rollShows", () => {
  it("moves every show of a block by the same weeks, keeping order, time, status and weekday", () => {
    const page = example("rina-vex");
    const now = new Date("2026-12-02T13:00:00Z");
    const rolled = rollShows(page, now, "week");
    expect(rolled).not.toBe(page);
    const [before] = eventsOf(page);
    const [after] = eventsOf(rolled);
    expect(after?.items.map((item) => item.date)).toEqual(["2026-12-08", "2026-12-10", "2026-12-12"]);
    expect(after?.items.map(({ date: _date, ...rest }) => rest)).toEqual(before?.items.map(({ date: _date, ...rest }) => rest));
    expect(after?.items.map((item) => weekday(item.date))).toEqual(before?.items.map((item) => weekday(item.date)));
    expect(after?.items.map((item) => item.time)).toEqual(["19:00", "19:00", "19:00"]);
    // Every other block is the very same object.
    page.blocks.forEach((block, index) => {
      if (block.type !== "events") expect(rolled.blocks[index]).toBe(block);
    });
    expect(rolled.profile).toBe(page.profile);
  });

  it("moves the /directions sample by whole months, so its month tabs stay as authored", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    for (const locale of LOCALES) {
      const page = directionsSample(locale, true);
      const rolled = rollShows(page, now, "month");
      const [before] = eventsOf(page);
      const [after] = eventsOf(rolled);
      expect(after?.items.map((item) => item.date)).toEqual(before?.items.map((item) => addMonths(item.date, 1)));
      expect(after?.items.map(({ date: _date, ...rest }) => rest)).toEqual(before?.items.map(({ date: _date, ...rest }) => rest));
      // Shows per month, in order: the first month still holds one show (e2e/poster.spec.ts reads it).
      const perMonth = (items: readonly { date: string }[]) => {
        const counts = new Map<string, number>();
        for (const item of items) counts.set(item.date.slice(0, 7), (counts.get(item.date.slice(0, 7)) ?? 0) + 1);
        return [...counts.values()];
      };
      expect(perMonth(after?.items ?? [])).toEqual(perMonth(before?.items ?? []));
      expect(perMonth(after?.items ?? [])[0]).toBe(1);
      // No sample show sits on a 29th to 31st, so nothing ever clamps.
      expect(before?.items.every((item) => Number(item.date.slice(8)) <= 28)).toBe(true);
      expect(datesOf(rolled).every((date) => !eventEnded({ date }, now))).toBe(true);
    }
  });

  it("moves each events block by its own units and leaves a current one alone", () => {
    const shows = (id: string, dates: string[]): BlockOf<"events"> => ({
      id,
      type: "events",
      visible: true,
      highlight: false,
      items: dates.map((date, index) => ({ date, city: "Berlin", venue: "Halle", url: `https://example.com/${id}/${String(index)}`, status: "few", time: "20:00" })),
    });
    const current = shows("current", ["2026-12-20", "2027-01-10"]);
    const old = shows("old", ["2026-11-03", "2026-11-17"]);
    const link: Block = { id: "link", type: "link", visible: true, highlight: false, title: "Tickets", url: "https://example.com/tickets" };
    const page: Page = { ...example("rina-vex"), blocks: [current, link, old] };
    const rolled = rollShows(page, new Date("2026-12-07T00:00:00Z"), "week");
    expect(rolled.blocks[0]).toBe(current);
    expect(rolled.blocks[1]).toBe(link);
    // 3 Nov → 8 Dec (5 weeks), the first Tuesday that has not ended on 7 Dec; 17 Nov moves with it.
    expect((rolled.blocks[2] as BlockOf<"events">).items.map((item) => item.date)).toEqual(["2026-12-08", "2026-12-22"]);
    expect((rolled.blocks[2] as BlockOf<"events">).items.every((item) => item.status === "few" && item.time === "20:00")).toBe(true);
  });

  it("returns the same page object when nothing moves: every example at the golden's `now`", () => {
    for (const [slug, page] of Object.entries(EXAMPLES)) {
      expect(rollShows(page, GOLDEN_NOW, "week"), slug).toBe(page);
      expect(rollShows(page, GOLDEN_NOW, "month"), slug).toBe(page);
    }
    const page = directionsSample("de", false);
    expect(rollShows(page, new Date("2026-12-01T00:00:00Z"), "month")).toBe(page);
  });

  it("keeps every example current on any later day, by whole weeks", () => {
    for (const now of [new Date("2027-03-20T18:00:00Z"), new Date("2027-09-01T00:00:00Z"), new Date("2031-02-28T12:00:00Z")]) {
      for (const [slug, page] of Object.entries(EXAMPLES)) {
        const rolled = rollShows(page, now, "week");
        const before = datesOf(page);
        const after = datesOf(rolled);
        expect(after.every((date) => !eventEnded({ date }, now)), `${slug} at ${now.toISOString()}`).toBe(true);
        after.forEach((date, index) => {
          const from = before[index] ?? "";
          expect(daysBetween(from, date) % 7, `${slug}: ${from} → ${date}`).toBe(0);
          expect(weekday(date)).toBe(weekday(from));
        });
      }
    }
  });

  it("rolls the long-lists prototype by months: its fixed dates from 2027-01-03 never drain", () => {
    const now = new Date("2027-05-20T00:00:00Z");
    const page = longListsSample(directionsSample("en", true), "en");
    const rolled = rollShows(page, now, "month");
    const before = datesOf(page);
    const after = datesOf(rolled);
    expect(before[0]).toBe("2027-01-03");
    expect(after[0]).toBe("2027-06-03");
    expect(after.every((date) => !eventEnded({ date }, now))).toBe(true);
    // The order holds, and every date keeps its month relative to the first (so the ten month tabs stay).
    expect(after).toEqual([...after].sort());
    expect(after.map((date) => date.slice(0, 7))).toEqual(before.map((date) => addMonths(`${date.slice(0, 7)}-01`, 5).slice(0, 7)));
  });
});

// ─── The "sample words" guard ─────────────────────────────────────────────────────────────────────
//
// Fictional dates roll forward, so a title or show name that is true only in a certain year, week, month, season or
// holiday becomes false. The /directions sample rolls by months, so there a weekday is not kept either.

/** Words no events title or show name of a fictional page may hold. */
const EVERY_PAGE = [
  // Relative time.
  ...["this week", "this month", "next week", "this weekend", "tonight", "today", "tomorrow"],
  ...["diese Woche", "diesen Monat", "nächste Woche", "heute", "morgen", "heute Abend"],
  ...["هذا الأسبوع", "هذا الشهر", "الأسبوع القادم", "الليلة", "اليوم", "غدًا", "غدا"],
  // Holidays.
  ...["christmas", "xmas", "new year", "easter", "halloween", "valentine", "ramadan", "eid"],
  ...["weihnacht", "weihnachten", "silvester", "neujahr", "ostern", "advent", "fasching", "karneval", "ramadan"],
  ...["العيد", "عيد", "رمضان", "الميلاد", "رأس السنة"],
  // Seasons and the moon.
  ...["spring", "summer", "autumn", "fall", "winter", "full moon", "new moon"],
  ...["frühling", "frühjahr", "sommer", "herbst", "winter", "vollmond", "neumond"],
  ...["الربيع", "الصيف", "الخريف", "الشتاء", "شتوي", "صيفي", "البدر"],
];

/** Also forbidden on the month-rolled /directions sample: weekdays (a month is no whole number of weeks). */
const MONTH_ROLLED = [
  ...["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "weekend"],
  ...["montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag", "sonntag", "sonnabend", "wochenende"],
  ...["الاثنين", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد", "نهاية الأسبوع"],
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A whole-word, case-insensitive matcher. Latin words use `\b`; Arabic, which `\b` does not see, is bounded by the
 * string's ends, white space or punctuation, so `عيد` does not match inside `سعيد`.
 */
function wordPattern(word: string): RegExp {
  return /[؀-ۿ]/.test(word)
    ? new RegExp(`(?<=^|[\\s\\p{P}])${escape(word)}(?=$|[\\s\\p{P}])`, "iu")
    : new RegExp(`\\b${escape(word)}\\b`, "iu");
}

/** The events titles and show names of a page. */
function eventWords(page: Page): string[] {
  return eventsOf(page).flatMap((block) => [block.title ?? "", ...block.items.map((item) => item.name ?? "")]).filter(Boolean);
}

/** One line per word found: the page, its locale, the word and the text it stands in. */
function findWords(label: string, locale: string, page: Page, words: readonly string[]): string[] {
  // A word two languages share ("winter", "ramadan") is reported once.
  const patterns = [...new Set(words.map((word) => word.toLowerCase()))].map((word) => [word, wordPattern(word)] as const);
  return eventWords(page).flatMap((text) => patterns.filter(([, pattern]) => pattern.test(text)).map(([word]) => `${label} (${locale}): "${word}" in "${text}"`));
}

describe("sample words", () => {
  it("finds whole words only, in Latin and Arabic script", () => {
    const page = (title: string, name = "Show"): Page => ({
      ...example("rina-vex"),
      blocks: [{ id: "e", type: "events", visible: true, highlight: false, title, items: [{ date: "2027-01-05", city: "x", venue: "y", url: "https://example.com/e", status: "onsale", name }] }],
    });
    const found = (title: string, name?: string, words = EVERY_PAGE) => findWords("fixture", "xx", page(title, name), words);
    expect(found("Live this week")).toEqual(['fixture (xx): "this week" in "Live this week"']);
    expect(found("Winter-Open-Air")).toEqual(['fixture (xx): "winter" in "Winter-Open-Air"']);
    expect(found("Shows", "Supper club: Spring greens")).toEqual(['fixture (xx): "spring" in "Supper club: Spring greens"']);
    expect(found("Adventure night")).toEqual([]);
    expect(found("Springfield", "Falling")).toEqual([]);
    expect(found("حلويات العيد")).toContain('fixture (xx): "العيد" in "حلويات العيد"');
    expect(found("«عيد» الحي")).toContain('fixture (xx): "عيد" in "«عيد» الحي"');
    expect(found("ليلة سعيدة", "عيدان")).toEqual([]);
    expect(found("حفل شتوي في الهواء الطلق")).toEqual(['fixture (xx): "شتوي" in "حفل شتوي في الهواء الطلق"']);
    expect(found("Speedrun Tuesday", undefined, MONTH_ROLLED)).toEqual(['fixture (xx): "tuesday" in "Speedrun Tuesday"']);
    expect(found("حفلة الجمعة", undefined, MONTH_ROLLED)).toEqual(['fixture (xx): "الجمعة" in "حفلة الجمعة"']);
  });

  it("no fictional preview page (examples, the journalist, the Laufbahn applicants) names a year, relative time, holiday or season", () => {
    const now = new Date("2026-12-02T13:00:00Z");
    const checked: string[] = [];
    const failures: string[] = [];
    let withShows = 0;
    for (const [slug, preview] of Object.entries(PREVIEWS)) {
      if (!preview.sample) continue;
      for (const locale of Object.keys(preview.pages)) {
        const found = previewPage(slug, locale, now);
        if (!found) throw new Error(`${slug} (${locale}) did not load`);
        checked.push(`${slug}/${locale}`);
        if (eventWords(found.page).length > 0) withShows += 1;
        failures.push(...findWords(slug, locale, found.page, EVERY_PAGE));
        // A year in a title stops being true once the dates roll past it.
        for (const text of eventWords(found.page)) if (/\b20\d\d\b/.test(text)) failures.push(`${slug} (${locale}): a year in "${text}"`);
      }
    }
    expect(failures).toEqual([]);
    // Every example page and every language of the journalist and the applicants was looked at.
    expect(checked).toEqual(expect.arrayContaining(["journalist/de", "journalist/en", "journalist/ar", "jonas-brandt/de", "jonas-brandt/en", "karim-nasser/ar", "rina-vex/en"]));
    expect(checked.length).toBeGreaterThanOrEqual(Object.keys(EXAMPLES).length);
    expect(withShows).toBeGreaterThan(20);
  });

  it("the month-rolled /directions sample names no year, relative time, holiday, season or weekday (de, en, ar)", () => {
    const failures: string[] = [];
    for (const locale of LOCALES) {
      const poster = directionsSample(locale, true);
      const pages: [string, Page][] = [
        ["directions", directionsSample(locale, false)],
        ["directions/poster", poster],
        ["directions/poster?page=long-lists", longListsSample(poster, locale)],
      ];
      for (const [label, page] of pages) {
        expect(eventWords(page).length, `${label} (${locale})`).toBeGreaterThan(0);
        failures.push(...findWords(label, locale, page, [...EVERY_PAGE, ...MONTH_ROLLED]));
        for (const text of eventWords(page)) if (/\b20\d\d\b/.test(text)) failures.push(`${label} (${locale}): a year in "${text}"`);
      }
    }
    expect(failures).toEqual([]);
  });
});
