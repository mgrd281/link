import type { BookingHours } from "@linkyo/blocks/booking";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { BookingWeekList } from "@/features/directions/shared/booking-parts";
import { addDays, wallToInstant, weekdayOf } from "@/lib/time/zoned";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { openingScript, readOpening, sampleOpening } from "./opening";
import { SAMPLE_HOURS } from "./sample-offer";

// The opening line of a page with opening hours (programme D4 item 3): what the database answers is read strictly, and
// the script the page carries is run here against a fake page, at moments a visitor could read it.

const MESSAGES = { de, en, ar };
type Lang = keyof typeof MESSAGES;
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: Lang; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as never })),
}));

/** The instant a wall clock in `zone` shows `time` on `day`. */
function zonedToInstant(zone: string, day: string, time: string): Date {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return wallToInstant(zone, year, month, date, hour, minute).instant;
}

const BERLIN = "Europe/Berlin";
/** Monday, 7 June 2027. */
const MONDAY = "2027-06-07";
type Ranges = [number, number][];
interface Answer {
  timeZone: string;
  opening: { day: string; ranges: Ranges }[];
}

/** Fourteen days from `first`, each with the ranges of its weekday (0 Sunday … 6 Saturday). */
const answer = (week: Partial<Record<number, Ranges>>, { first = MONDAY, zone = BERLIN, days = 14 } = {}): Answer => ({
  timeZone: zone,
  opening: Array.from({ length: days }, (_, index) => {
    const day = addDays(first, index);
    return { day, ranges: week[weekdayOf(day)] ?? [] };
  }),
});
const SHOP = answer({ 1: [[540, 780], [840, 1200]], 2: [[540, 780]], 6: [[600, 840]] });

interface FakePage {
  /** The words the line shows and whether it carries `data-open` (its green dot). */
  line: () => { text: string; open: boolean };
  /** Moves the clock and lets the page's timer run. */
  at: (day: string, time: string) => void;
  timers: number;
  hide: (hidden: boolean) => void;
}

/** Runs the page's script at `time` on `day`, on the wall clock of `zone`, in a page that is loaded (or loads later). */
async function run(hours: unknown, day: string, time: string, { lang = "de", zone = BERLIN, loaded = true, resting = "RESTING" } = {}): Promise<FakePage & { load: () => void }> {
  const script = await openingScript(hours, lang);
  if (script === null) throw new Error("no script");
  const words = { textContent: resting };
  const marks = new Set<string>();
  const line = { lastElementChild: words, setAttribute: (name: string) => marks.add(name), removeAttribute: (name: string) => marks.delete(name) };
  const listeners = new Map<string, () => void>();
  const ticks: (() => void)[] = [];
  let now = zonedToInstant(zone, day, time);
  const document = {
    readyState: loaded ? "complete" : "interactive",
    hidden: false,
    querySelectorAll: (selector: string) => (selector === "[data-opening]" ? [line] : []),
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
  };
  class FakeDate extends Date {
    constructor() {
      super(now.getTime());
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- that text is what is under test
  const page = new Function("document", "Date", "setInterval", "addEventListener", script) as (...globals: unknown[]) => void;
  page(document, FakeDate, (tick: () => void) => ticks.push(tick), (type: string, listener: () => void) => listeners.set(type, listener));
  return {
    line: () => ({ text: words.textContent, open: marks.has("data-open") }),
    at: (nextDay, nextTime) => {
      now = zonedToInstant(zone, nextDay, nextTime);
      for (const tick of ticks) tick();
    },
    get timers() {
      return ticks.length;
    },
    hide: (hidden) => {
      document.hidden = hidden;
      listeners.get("visibilitychange")?.();
    },
    load: () => listeners.get("load")?.(),
  };
}
const said = async (hours: unknown, day: string, time: string, options?: Parameters<typeof run>[3]) => (await run(hours, day, time, options)).line();

describe("the answer of public_page_extras(), read strictly", () => {
  it("takes fourteen days with the page's weekday words", () => {
    const read = readOpening(SHOP, "de");
    expect(read?.zone).toBe(BERLIN);
    expect(read?.days).toHaveLength(14);
    expect(read?.days[0]).toEqual([MONDAY, "Mo", [[540, 780], [840, 1200]]]);
    expect(read?.days[2]).toEqual(["2027-06-09", "Mi", []]);
    expect(readOpening(SHOP, "en")?.days[0]?.[1]).toBe("Mon");
    expect(readOpening(SHOP, "ar")?.days[0]?.[1]).toBe("الاثنين");
  });

  it("is null for anything else: one wrong part, no line", async () => {
    const day = (ranges: unknown, name = MONDAY) => ({ timeZone: BERLIN, opening: [{ day: name, ranges }] });
    const wrong: unknown[] = [
      null,
      "x",
      [],
      {},
      { timeZone: BERLIN },
      { timeZone: BERLIN, opening: [] },
      { timeZone: BERLIN, opening: null },
      { timeZone: "Mars/Olympus", opening: SHOP.opening },
      { timeZone: "+02:00", opening: SHOP.opening },
      { opening: SHOP.opening },
      answer({}, { days: 32 }),
      { timeZone: BERLIN, opening: [SHOP.opening[0], SHOP.opening[2]] },
      { timeZone: BERLIN, opening: [SHOP.opening[1], SHOP.opening[0]] },
      { timeZone: BERLIN, opening: [null] },
      day([], "2027-6-7"),
      day([], "2027-02-30"),
      day([], "2027-13-01"),
      day(null),
      day([[540]]),
      day([[540, 780, 800]]),
      day([[540, 540]]),
      day([[780, 540]]),
      day([[-1, 540]]),
      day([[540, 1441]]),
      day([[540.5, 780]]),
      day([["540", 780]]),
      day([[840, 1200], [540, 780]]),
      day([[540, 780], [779, 900]]),
    ];
    for (const raw of wrong) {
      expect(readOpening(raw, "de"), JSON.stringify(raw)).toBeNull();
      expect(await openingScript(raw, "de"), JSON.stringify(raw)).toBeNull();
    }
    // Today's answer, before the migration has been run: hours without `opening`.
    expect(readOpening({ timeZone: BERLIN, days: [{ weekday: 1, ranges: [[540, 780]] }] }, "de")).toBeNull();
  });

  it("takes touching ranges, a whole day and one day alone", () => {
    expect(readOpening({ timeZone: BERLIN, opening: [{ day: MONDAY, ranges: [[0, 720], [720, 1440]] }] }, "de")?.days[0]?.[2]).toEqual([[0, 720], [720, 1440]]);
  });
});

describe("the script in the page", () => {
  it("says open until, opens today, and opens on a later day", async () => {
    expect(await said(SHOP, MONDAY, "10:00")).toEqual({ text: "Jetzt geöffnet · bis 13:00", open: true });
    expect(await said(SHOP, MONDAY, "09:00")).toEqual({ text: "Jetzt geöffnet · bis 13:00", open: true });
    expect(await said(SHOP, MONDAY, "08:59")).toEqual({ text: "Öffnet heute 09:00", open: false });
    // At 13:00 it is closed: the range's end is not in it.
    expect(await said(SHOP, MONDAY, "13:00")).toEqual({ text: "Öffnet heute 14:00", open: false });
    expect(await said(SHOP, MONDAY, "20:00")).toEqual({ text: "Öffnet Di 09:00", open: false });
    // Tuesday after hours: Wednesday to Friday are closed, Saturday is four days ahead.
    expect(await said(SHOP, "2027-06-08", "15:00")).toEqual({ text: "Öffnet Sa 10:00", open: false });
    expect(await said(SHOP, "2027-06-12", "15:00")).toEqual({ text: "Öffnet Mo 09:00", open: false });
  });

  it("speaks the page's language, with the times as they are", async () => {
    expect(await said(SHOP, MONDAY, "10:00", { lang: "en" })).toEqual({ text: "Open now · until 13:00", open: true });
    expect(await said(SHOP, MONDAY, "20:00", { lang: "en" })).toEqual({ text: "Opens Tue 09:00", open: false });
    expect(await said(SHOP, MONDAY, "10:00", { lang: "ar" })).toEqual({ text: "مفتوح الآن · حتى 13:00", open: true });
    expect(await said(SHOP, MONDAY, "13:30", { lang: "ar" })).toEqual({ text: "يفتح اليوم 14:00", open: false });
    expect(await said(SHOP, "2027-06-12", "15:00", { lang: "ar" })).toEqual({ text: "يفتح الاثنين 09:00", open: false });
  });

  it("joins an evening with the night after it, and names midnight by its side", async () => {
    // Fridays 20:00 to 24:00, Saturdays 0:00 to 02:30 and 18:00 to 24:00; the Sunday is closed.
    const bar = answer({ 5: [[1200, 1440]], 6: [[0, 150], [1080, 1440]] });
    expect(await said(bar, "2027-06-11", "23:30")).toEqual({ text: "Jetzt geöffnet · bis 02:30", open: true });
    expect(await said(bar, "2027-06-12", "00:00")).toEqual({ text: "Jetzt geöffnet · bis 02:30", open: true });
    expect(await said(bar, "2027-06-12", "02:30")).toEqual({ text: "Öffnet heute 18:00", open: false });
    expect(await said(bar, "2027-06-12", "19:00")).toEqual({ text: "Jetzt geöffnet · bis 24:00", open: true });
    // A day that opens at midnight reads 00:00.
    const early = answer({ 3: [[0, 300]] });
    expect(await said(early, "2027-06-08", "23:59")).toEqual({ text: "Öffnet Mi 00:00", open: false });
  });

  it("around the clock it says open and no end", async () => {
    const always = answer(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [day, [[0, 1440]] as Ranges])));
    expect(await said(always, MONDAY, "03:00")).toEqual({ text: "Jetzt geöffnet", open: true });
    // On the last day the page knows as well: it does not know of an end.
    expect(await said(always, "2027-06-20", "23:59")).toEqual({ text: "Jetzt geöffnet", open: true });
    // Two whole days, then an end: in the last 24 hours the end is named.
    const long = answer({ 1: [[0, 1440]], 2: [[0, 1080]] });
    expect(await said(long, MONDAY, "12:00")).toEqual({ text: "Jetzt geöffnet", open: true });
    expect(await said(long, MONDAY, "19:00")).toEqual({ text: "Jetzt geöffnet · bis 18:00", open: true });
  });

  it("looks six days ahead and no further, and says closed after that", async () => {
    const week = (day: string): Answer => ({ timeZone: BERLIN, opening: answer({}).opening.map((entry) => (entry.day === day ? { ...entry, ranges: [[600, 720]] } : entry)) });
    expect(await said(week("2027-06-13"), MONDAY, "08:00")).toEqual({ text: "Öffnet So 10:00", open: false });
    expect(await said(week("2027-06-14"), MONDAY, "08:00")).toEqual({ text: "Zurzeit geschlossen", open: false });
    expect(await said(week("2027-06-17"), MONDAY, "08:00")).toEqual({ text: "Zurzeit geschlossen", open: false });
    expect(await said(answer({}), MONDAY, "12:00")).toEqual({ text: "Zurzeit geschlossen", open: false });
  });

  it("goes by the studio's clock, wherever the visitor is", async () => {
    const tokyo = answer({ 2: [[540, 1080]] }, { first: MONDAY, zone: "Asia/Tokyo" });
    // Monday, 23:00 in Berlin is Tuesday, 06:00 in Tokyo.
    expect(await said(tokyo, MONDAY, "23:00")).toEqual({ text: "Öffnet heute 09:00", open: false });
  });

  it("keeps the resting words on a day it does not know (an old copy), in the page's language", async () => {
    expect(await said(SHOP, "2027-06-21", "10:00")).toEqual({ text: "Das sind auch die Öffnungszeiten", open: false });
    expect(await said(SHOP, "2027-06-06", "10:00", { lang: "en" })).toEqual({ text: "These are also the opening hours", open: false });
  });

  it("waits for the page to load, then follows the clock and rests in a hidden tab", async () => {
    const page = await run(SHOP, MONDAY, "12:59", { loaded: false });
    expect(page.line().text).toBe("RESTING");
    page.load();
    expect(page.line()).toEqual({ text: "Jetzt geöffnet · bis 13:00", open: true });
    expect(page.timers).toBe(1);
    page.at(MONDAY, "13:00");
    expect(page.line()).toEqual({ text: "Öffnet heute 14:00", open: false });
    page.hide(true);
    page.at(MONDAY, "14:00");
    expect(page.line().text).toBe("Öffnet heute 14:00");
    page.hide(false);
    expect(page.line()).toEqual({ text: "Jetzt geöffnet · bis 20:00", open: true });
  });

  it("follows the change of clocks: the hours are the wall's", async () => {
    // Sunday, 28 March 2027: 02:00 becomes 03:00 in Berlin.
    const night = answer({ 0: [[60, 240]] }, { first: "2027-03-27" });
    expect(await said(night, "2027-03-28", "01:30")).toEqual({ text: "Jetzt geöffnet · bis 04:00", open: true });
    expect(await said(night, "2027-03-28", "03:59")).toEqual({ text: "Jetzt geöffnet · bis 04:00", open: true });
    // The next Sunday is seven days ahead.
    expect(await said(night, "2027-03-28", "04:00")).toEqual({ text: "Zurzeit geschlossen", open: false });
  });

  it("is small, cannot end its tag, and touches nothing but the line", async () => {
    const script = (await openingScript(SHOP, "ar")) ?? "";
    expect(script).not.toMatch(/<[/!]|<script/i);
    expect(script.length).toBeLessThan(3200);
    expect(script).not.toMatch(/cookie|storage|fetch|navigator|innerHTML|eval/i);
    // A new line or a quote in the words stays inside the string.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- compiled only, never run
    expect(() => new Function(script)).not.toThrow();
  });
});

describe("the line in the cached page", () => {
  const week = (lang: Lang, opening?: true) =>
    renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: lang,
        messages: MESSAGES[lang],
        timeZone: BERLIN,
        children: createElement(BookingWeekList, { heading: "h3", week: { zone: BERLIN, groups: [{ from: 1, to: 5, ranges: [[540, 780]] }], ...(opening ? { opening } : {}) } }),
      }),
    );

  it("stands under the week's heading with words that are always true, a grey dot and no state", () => {
    for (const lang of ["de", "en", "ar"] as const) {
      const html = week(lang, true);
      expect(html.indexOf("</h3><p data-opening")).toBeGreaterThan(-1);
      expect(html.indexOf("data-opening")).toBeLessThan(html.indexOf("<dl"));
      // The script writes into the line's last child: the words' box.
      expect(html).toContain(`<span class="min-w-0">${MESSAGES[lang].creator.opening.label}</span></p>`);
      expect(html).not.toContain("data-open=");
      expect(html).not.toContain(MESSAGES[lang].creator.opening.always);
    }
  });

  it("is not there on a page whose hours are booking hours only", () => {
    expect(week("de")).not.toContain("data-opening");
    expect(week("de")).not.toContain(MESSAGES.de.creator.opening.label);
  });
});

describe("the sample's opening hours", () => {
  it("are fourteen days from today in Berlin, in the shape the database answers", () => {
    // Sunday, 23:30 UTC: Monday in Berlin.
    const sample = sampleOpening(SAMPLE_HOURS, new Date("2027-06-06T23:30:00Z"));
    expect(sample.opening).toHaveLength(14);
    expect(sample.opening[0]).toEqual({ day: MONDAY, ranges: [[540, 780], [840, 1080]] });
    expect(sample.opening[5]).toEqual({ day: "2027-06-12", ranges: [[600, 840]] });
    expect(sample.opening[6]).toEqual({ day: "2027-06-13", ranges: [] });
    expect(sample.days).toBe(SAMPLE_HOURS.days);
    expect(readOpening(sample, "de")?.days).toHaveLength(14);
    const read: BookingHours["days"] = sample.days;
    expect(read).toHaveLength(6);
  });
});
