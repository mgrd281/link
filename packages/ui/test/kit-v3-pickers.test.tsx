import { readFileSync } from "node:fs";
import path from "node:path";

import { Direction } from "radix-ui";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AddToCalendar } from "../src/add-to-calendar";
import { Calendar, CalendarView, type CalendarProps } from "../src/calendar";
import { Combobox } from "../src/combobox";
import { filterCommands, normalizeQuery } from "../src/command-palette";
import { icons } from "../src/icons";
import { calendarMove, clampDay, daysInMonth, isCalendarDay, isoWeekday, monthWeeks, shiftDayByMonths, shiftMonth, weekdayOrder, type CalendarKey } from "../src/lib/days";
import { Menu } from "../src/menu";
import { SelectionSummary, Stepper } from "../src/stepper";
import { TimeSlotGroup, type TimeSlotPeriod } from "../src/time-slot-group";

const SRC = path.resolve(import.meta.dirname, "../src");
/** The code without its comments. */
const code = (file: string) =>
  readFileSync(path.join(SRC, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
/** The pieces of D2.2's second half. */
const FILES = ["calendar.tsx", "time-slot-group.tsx", "stepper.tsx", "combobox.tsx", "add-to-calendar.tsx", "menu.tsx", "lib/days.ts"];

describe("kit v3, second half: the rules every piece keeps (ADR 0127, D2.2)", () => {
  it("uses no palette, tint or disabled-grey class, no shadow, no underline and no console marker", () => {
    for (const file of FILES) {
      const text = code(file);
      expect(text.length, file).toBeGreaterThan(100);
      expect(text, file).not.toMatch(/\b(?:bg|text|border|ring|outline|fill|stroke)-(?:teal|gray|graphite|night|lime|ink|white|paper)(?:-\d+)?\b/);
      expect(text, file).not.toMatch(/\btint-/);
      expect(text, file).not.toMatch(/\b(?:drop-|inset-|text-)?shadow-(?!none)/);
      expect(text, file).not.toMatch(/\bunderline\b|decoration-/);
      expect(text, file).not.toMatch(/data-console/);
      expect(text, file).not.toMatch(/fg-disabled/);
    }
  });

  it("moves only where motion is allowed: every animation is motion-safe, every transition stops under reduced motion", () => {
    for (const file of FILES) {
      const text = code(file);
      for (const match of text.matchAll(/(\S*)animate-[a-z-]+/g)) expect(match[0], file).toMatch(/motion-safe:/);
      const transitions = [...text.matchAll(/\btransition-(?:colors|\[)/g)].length;
      const stops = [...text.matchAll(/motion-reduce:transition-none/g)].length;
      expect(stops, file).toBeGreaterThanOrEqual(transitions);
    }
  });

  it("names no German, English or Arabic word: all words are props", () => {
    for (const file of FILES) {
      const jsxText = [...code(file).matchAll(/>([^<>{};=]*[A-Za-zÄÖÜäöüß\u0600-\u06FF][^<>{};=]*)<\//g)].map(([, words]) => (words ?? "").trim()).filter(Boolean);
      expect(jsxText, file).toEqual([]);
    }
  });

  it("draws no third-party logo in the add-to-calendar menu", () => {
    expect(code("add-to-calendar.tsx")).not.toMatch(/simple-icons|PlatformIcon|google|outlook|apple/i);
  });
});

describe("calendar days (lib/days.ts)", () => {
  it("knows real days, weekdays and month lengths", () => {
    expect(isCalendarDay("2028-02-29")).toBe(true);
    expect(isCalendarDay("2027-02-29")).toBe(false);
    expect(isCalendarDay("2027-13-01")).toBe(false);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2100-02")).toBe(28);
    expect(daysInMonth("2000-02")).toBe(29);
    expect(isoWeekday("2027-03-28")).toBe(7); // a Sunday, the day Berlin moves its clocks
    expect(shiftMonth("2027-12", 1)).toBe("2028-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftDayByMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(shiftDayByMonths("2028-02-29", 12)).toBe("2029-02-28");
  });

  it("lays a month out from the week's first day: Monday in German, Saturday in Egyptian Arabic", () => {
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(weekdayOrder(6)).toEqual([6, 7, 1, 2, 3, 4, 5]);
    // March 2027 starts on a Monday.
    const de = monthWeeks("2027-03", 1);
    expect(de[0]?.[0]).toBe("2027-03-01");
    expect(de).toHaveLength(5);
    expect(de.at(-1)).toEqual(["2027-03-29", "2027-03-30", "2027-03-31", null, null, null, null]);
    const ar = monthWeeks("2027-03", 6);
    expect(ar[0]).toEqual([null, null, "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"]);
    expect(ar.flat().filter(Boolean)).toHaveLength(31);
    // February 2027 on a Monday start fills exactly four rows.
    expect(monthWeeks("2027-02", 1)).toHaveLength(4);
  });
});

describe("the date grid's keyboard model (APG), in German and in Arabic", () => {
  const de = { rtl: false, weekStart: 1 as const };
  const ar = { rtl: true, weekStart: 6 as const };
  const move = (day: string, key: CalendarKey, options: typeof de | typeof ar, shiftKey = false) => calendarMove(day, key, { ...options, shiftKey });

  it("de: → is tomorrow, ← yesterday, ↓ and ↑ a week, across months and years", () => {
    expect(move("2027-03-10", "ArrowRight", de)).toBe("2027-03-11");
    expect(move("2027-03-10", "ArrowLeft", de)).toBe("2027-03-09");
    expect(move("2027-03-31", "ArrowRight", de)).toBe("2027-04-01");
    expect(move("2027-03-10", "ArrowDown", de)).toBe("2027-03-17");
    expect(move("2027-03-03", "ArrowUp", de)).toBe("2027-02-24");
    expect(move("2027-12-31", "ArrowRight", de)).toBe("2028-01-01");
  });

  it("ar: the arrows are mirrored, ← is tomorrow and → yesterday; ↓ and ↑ stay a week", () => {
    expect(move("2027-03-10", "ArrowLeft", ar)).toBe("2027-03-11");
    expect(move("2027-03-10", "ArrowRight", ar)).toBe("2027-03-09");
    expect(move("2027-03-31", "ArrowLeft", ar)).toBe("2027-04-01");
    expect(move("2027-03-10", "ArrowDown", ar)).toBe("2027-03-17");
    expect(move("2027-03-10", "ArrowUp", ar)).toBe("2027-03-03");
  });

  it("Home and End go to the ends of the focused week, which starts on Monday in de and on Saturday in ar", () => {
    // Wednesday 10 March 2027.
    expect(move("2027-03-10", "Home", de)).toBe("2027-03-08");
    expect(move("2027-03-10", "End", de)).toBe("2027-03-14");
    expect(move("2027-03-10", "Home", ar)).toBe("2027-03-06");
    expect(move("2027-03-10", "End", ar)).toBe("2027-03-12");
    // On the first and last day of the week they stay.
    expect(move("2027-03-06", "Home", ar)).toBe("2027-03-06");
    expect(move("2027-03-14", "End", de)).toBe("2027-03-14");
  });

  it("Home and End stay in the month: a first or last row that starts or ends in blanks ends at the 1st or the last day", () => {
    // ar, March 2027 (Saturday first): the first row is [–, –, 1, 2, 3, 4, 5], the last [27, 28, 29, 30, 31, –, –].
    expect(move("2027-03-03", "Home", ar)).toBe("2027-03-01");
    expect(move("2027-03-05", "End", ar)).toBe("2027-03-05");
    expect(move("2027-03-31", "End", ar)).toBe("2027-03-31");
    expect(move("2027-03-29", "Home", ar)).toBe("2027-03-27");
    // de, March 2027 (Monday first): the last row is [29, 30, 31, –, –, –, –]; April starts on a Thursday.
    expect(move("2027-03-30", "End", de)).toBe("2027-03-31");
    expect(move("2027-03-30", "Home", de)).toBe("2027-03-29");
    expect(move("2027-04-02", "Home", de)).toBe("2027-04-01");
    expect(move("2027-04-02", "End", de)).toBe("2027-04-04");
    // Every day of a year: Home and End never leave the day's month.
    for (const options of [de, ar]) {
      for (let day = "2027-01-01"; day < "2028-01-01"; day = move(day, "ArrowRight", de)) {
        expect(move(day, "Home", options).slice(0, 7), `${day} Home`).toBe(day.slice(0, 7));
        expect(move(day, "End", options).slice(0, 7), `${day} End`).toBe(day.slice(0, 7));
      }
    }
  });

  it("PageUp and PageDown move a month (the month's last day when it is shorter), with Shift a year", () => {
    for (const options of [de, ar]) {
      expect(move("2027-03-31", "PageUp", options)).toBe("2027-02-28");
      expect(move("2027-01-31", "PageDown", options)).toBe("2027-02-28");
      expect(move("2027-12-15", "PageDown", options)).toBe("2028-01-15");
      expect(move("2028-02-29", "PageDown", options, true)).toBe("2029-02-28");
      expect(move("2027-03-10", "PageUp", options, true)).toBe("2026-03-10");
    }
  });

  it("is held inside the days that can be reached", () => {
    expect(clampDay("2027-02-27", "2027-03-01", "2027-04-30")).toBe("2027-03-01");
    expect(clampDay("2027-05-01", "2027-03-01", "2027-04-30")).toBe("2027-04-30");
    expect(clampDay("2027-03-15", "2027-03-01")).toBe("2027-03-15");
  });
});

/** A month of the booking flow's kind: Sundays closed, the 18th sold out, the 10th chosen, today the 8th. */
const WEEKDAYS = { de: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], ar: ["ن", "ث", "ر", "خ", "ج", "س", "ح"] };
const NAMES = {
  de: ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"],
  ar: ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
};
const calendarProps = (locale: "de" | "ar"): CalendarProps => ({
  month: "2027-03",
  monthLabel: locale === "de" ? "März 2027" : "مارس 2027",
  weekStart: locale === "de" ? 1 : 6,
  weekdays: WEEKDAYS[locale],
  weekdayNames: NAMES[locale],
  hrefFor: (day) => `?day=${day}`,
  dayLabel: (day, state) => [day, state.unavailable, state.today ? "heute" : undefined].filter(Boolean).join(", "),
  unavailable: (day) => (isoWeekday(day) === 7 ? "geschlossen" : day === "2027-03-18" ? "ausgebucht" : undefined),
  selected: "2027-03-10",
  today: "2027-03-08",
  min: "2027-03-08",
  previous: { label: "Voriger Monat", href: "?month=2027-02" },
  next: { label: "Nächster Monat", href: "?month=2027-04" },
  legend: "ausgebucht oder geschlossen",
});
const inDirection = (dir: "ltr" | "rtl", element: ReactElement) => renderToStaticMarkup(<Direction.Provider dir={dir}>{element}</Direction.Provider>);

describe("Calendar", () => {
  it("is a plain table of links on the server and without JavaScript: no grid role, no roving tabindex", () => {
    const html = renderToStaticMarkup(<Calendar {...calendarProps("de")} />);
    expect(html).toMatch(/^<div[^>]*><div[^>]*><p id="[^"]+" aria-live="polite"/);
    expect(html).toContain("<table");
    expect(html).not.toContain('role="grid"');
    expect(html).not.toContain("tabindex");
    expect(html).toContain('href="?day=2027-03-10"');
    expect(html).toContain('href="?month=2027-04"');
    // Every day a link: from the 8th (the first that can be reached) to the 31st, without the three closed Sundays and the sold-out 18th.
    expect([...html.matchAll(/<a data-day="/g)]).toHaveLength(24 - 3 - 1);
  });

  it("puts the weekday heads in the week's order, short in German, narrow in Arabic, named in full", () => {
    const de = renderToStaticMarkup(<Calendar {...calendarProps("de")} />);
    const heads = (html: string) => [...html.matchAll(/<th [^>]*><span aria-hidden="true">([^<]+)<\/span><span class="sr-only">([^<]+)</g)].map(([, short, full]) => `${short ?? ""}/${full ?? ""}`);
    expect(heads(de)).toEqual(["Mo/Montag", "Di/Dienstag", "Mi/Mittwoch", "Do/Donnerstag", "Fr/Freitag", "Sa/Samstag", "So/Sonntag"]);
    const ar = renderToStaticMarkup(<Calendar {...calendarProps("ar")} />);
    expect(heads(ar)).toEqual(["س/السبت", "ح/الأحد", "ن/الاثنين", "ث/الثلاثاء", "ر/الأربعاء", "خ/الخميس", "ج/الجمعة"]);
  });

  it("marks the chosen day with aria-current, a check glyph and a 2 px frame on the fill", () => {
    const html = renderToStaticMarkup(<Calendar {...calendarProps("de")} />);
    const chosen = /<a data-day="2027-03-10"[^>]*>(.*?)<\/a>/.exec(html);
    expect(chosen?.[0]).toContain('aria-current="date"');
    expect(chosen?.[0]).toMatch(/class="[^"]*\bborder-emphasis\b[^"]*\bborder-primary\b/);
    expect(chosen?.[1]).toContain("<svg");
    expect([...html.matchAll(/aria-current="date"/g)]).toHaveLength(1);
  });

  it("draws an unavailable day struck through with an en dash below, and says why in its name", () => {
    const html = renderToStaticMarkup(<Calendar {...calendarProps("de")} />);
    const sold = /<span data-day="2027-03-18"[^>]*>(.*?)<\/span><\/td>/.exec(html);
    expect(sold?.[0]).toContain('aria-label="2027-03-18, ausgebucht"');
    expect(sold?.[1]).toContain('class="line-through">18<');
    expect(sold?.[1]).toContain(">–<");
    expect(sold?.[0]).not.toContain("href");
    // The legend explains the dash once, under the grid.
    expect(html).toMatch(/<p class="[^"]*"><span aria-hidden="true">–<\/span>ausgebucht oder geschlossen<\/p>/);
  });

  it("marks today with a dot and a bold number, no frame (frames are the choice's alone), and leaves days before the first quiet", () => {
    const html = renderToStaticMarkup(<Calendar {...calendarProps("de")} />);
    const today = /<a data-day="2027-03-08"[^>]*>.*?<\/a>/.exec(html)?.[0] ?? "";
    expect(today).toMatch(/class="[^"]*\bfont-bold\b/);
    expect(today).not.toMatch(/class="[^"]*(?:^|[ "])border(?:-emphasis)?(?:[ "]|$)/);
    expect(today).toMatch(/<span aria-hidden="true" data-today="true"[^>]*>•<\/span>/);
    // Only today has the dot; the chosen day has its check and its frame.
    expect([...html.matchAll(/data-today/g)]).toHaveLength(1);
    expect(/<a data-day="2027-03-10"[^>]*>/.exec(html)?.[0]).toMatch(/\bborder-emphasis\b/);
    expect(/<a data-day="2027-03-08"[^>]*>/.exec(html)?.[0]).toContain('aria-label="2027-03-08, heute"');
    expect(html).not.toContain('data-day="2027-03-05"');
    expect(html).toContain(">5</span>");
    // A Sunday before the first day is only out of reach, not "closed": no strike, no dash.
    expect(html).toContain("<span>7</span>");
    expect(html).not.toContain('class="line-through">7<');
  });

  it("after hydration it is an APG grid: one day in the tab order, unavailable days disabled but reachable", () => {
    const html = inDirection("ltr", <CalendarView {...calendarProps("de")} interactive />);
    expect(html).toContain('role="grid"');
    expect([...html.matchAll(/role="row"/g)].length).toBe(1 + 5);
    expect([...html.matchAll(/tabindex="0"/g)]).toHaveLength(1);
    expect(/data-day="2027-03-10"[^>]*/.exec(html)?.[0]).toContain('tabindex="0"');
    expect(/<span data-day="2027-03-18"[^>]*>/.exec(html)?.[0]).toMatch(/role="link" aria-disabled="true" tabindex="-1"/);
    // Without JavaScript the same day is a disabled link outside the tab order.
    expect(/<span data-day="2027-03-18"[^>]*>/.exec(renderToStaticMarkup(<Calendar {...calendarProps("de")} />))?.[0]).toMatch(/role="link" aria-disabled="true" aria-label/);
    expect(html).toMatch(/<td role="gridcell" aria-selected="true"[^>]*><a data-day="2027-03-10"/);
  });

  it("without a chosen day, today takes the tab stop; without today, the first day that can be chosen", () => {
    const noChoice = inDirection("ltr", <CalendarView {...calendarProps("de")} selected={undefined} interactive />);
    expect(/data-day="2027-03-08"[^>]*/.exec(noChoice)?.[0]).toContain('tabindex="0"');
    const noToday = inDirection("ltr", <CalendarView {...calendarProps("de")} selected={undefined} today={undefined} min="2027-03-14" interactive />);
    // The 14th is a Sunday (closed): the 15th is the first that can be chosen.
    expect(/data-day="2027-03-15"[^>]*/.exec(noToday)?.[0]).toContain('tabindex="0"');
  });

  it("leaves out an arrow it is not given, keeping its place", () => {
    const html = renderToStaticMarkup(<Calendar {...calendarProps("de")} previous={undefined} />);
    expect(html).not.toContain("Voriger Monat");
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*\bsize-control-md\b/);
  });

  it('in tone="creator" takes only creator roles: the accent, its edge, muted unavailable days', () => {
    const html = renderToStaticMarkup(<Calendar {...calendarProps("de")} tone="creator" />);
    expect(/<a data-day="2027-03-10"[^>]*>/.exec(html)?.[0]).toMatch(/border-creator-accent-edge bg-creator-accent font-semibold text-creator-accent-fg/);
    expect(/<span data-day="2027-03-18"[^>]*>/.exec(html)?.[0]).toContain("text-creator-fg-muted");
    expect(html).toContain("rounded-creator-card");
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:primary|selected|fg|line)\b/);
  });
});

const PERIODS: TimeSlotPeriod[] = [
  {
    label: "Vormittag",
    slots: [
      { value: "2027-03-10T08:00:00Z", label: "09:00" },
      { value: "2027-03-10T09:30:00Z", label: "10:30", accessibleLabel: "10:30 bis 11:30" },
    ],
  },
  { label: "Nachmittag", slots: [{ value: "2027-03-10T13:00:00Z", label: "14:00", unavailableLabel: "ausgebucht" }] },
];

describe("TimeSlotGroup", () => {
  it("is one radio group of native radios, a legend and a group per part of the day", () => {
    const html = renderToStaticMarkup(<TimeSlotGroup name="start" legend="Uhrzeit" note="Zeiten in Berlin" periods={PERIODS} value="2027-03-10T09:30:00Z" onChange={() => undefined} />);
    expect(html).toMatch(/^<fieldset aria-describedby="[^"]+-note"/);
    expect(html).toContain(">Uhrzeit</legend>");
    expect([...html.matchAll(/<input type="radio"[^>]* name="start"/g)]).toHaveLength(3);
    expect([...html.matchAll(/role="group" aria-labelledby=/g)]).toHaveLength(2);
    expect(html).toContain('aria-label="10:30 bis 11:30"');
  });

  it("has 44 px targets and tabular figures", () => {
    const html = renderToStaticMarkup(<TimeSlotGroup name="start" legend="Uhrzeit" periods={PERIODS} value={undefined} onChange={() => undefined} />);
    for (const label of html.match(/<label class="[^"]*"/g) ?? []) expect(label).toMatch(/\bmin-h-touch-target\b[^"]*\btabular-nums\b/);
  });

  it("draws the chosen time with a check glyph and a 2 px frame, from the radio's own state; the others have 1 px and no glyph", () => {
    const html = renderToStaticMarkup(<TimeSlotGroup name="start" legend="Uhrzeit" periods={PERIODS} value="2027-03-10T09:30:00Z" onChange={() => undefined} />);
    const labels = [...html.matchAll(/<label class="([^"]*)">(.*?)<\/label>/g)].filter(([, , inner]) => !inner?.includes("disabled"));
    expect(labels.filter(([, , inner]) => inner?.includes(` checked=""`))).toHaveLength(1);
    for (const [, classes, inner] of labels) {
      // 1 px at rest, 2 px and the fill only while its radio is checked: the browser's choice, not the prop.
      expect(classes).toMatch(/(?:^| )border(?: |$)/);
      expect(classes).toMatch(/\bhas-checked:border-emphasis\b/);
      expect(classes).toMatch(/\bhas-checked:bg-selected\b/);
      expect(classes).not.toMatch(/(?:^| )(?:border-emphasis|bg-selected|border-primary)(?: |$)/);
      // Every time carries the check; it shows only inside a checked label.
      expect(inner).toMatch(/<svg [^>]*class="[^"]*\bhidden\b[^"]*\bgroup-has-checked\/slot:block\b/);
    }
  });

  it("without onChange (a GET form without JavaScript) draws every time alike: what the visitor taps is what looks chosen", () => {
    const at = (value: string | undefined) =>
      [...renderToStaticMarkup(<TimeSlotGroup name="start" legend="Uhrzeit" periods={PERIODS} value={value} />).matchAll(/<label class="([^"]*)">(.*?)<\/label>/g)].map(([, classes, inner]) => [
        classes,
        inner?.replace(/ checked=""/, ""),
      ]);
    // The labels' classes and glyphs do not depend on which time is chosen first: only the radio's `checked` does.
    expect(at("2027-03-10T08:00:00Z")).toEqual(at("2027-03-10T09:30:00Z"));
    expect(at("2027-03-10T08:00:00Z")).toEqual(at(undefined));
  });

  it("says why a time cannot be chosen, in words, struck through", () => {
    const html = renderToStaticMarkup(<TimeSlotGroup name="start" legend="Uhrzeit" periods={PERIODS} value={undefined} onChange={() => undefined} />);
    expect(html).toMatch(/disabled="" aria-describedby="([^"]+)"[^>]*>.*?<span class="line-through">14:00<\/span><\/span><span id="\1" class="[^"]*">ausgebucht<\/span>/);
  });

  it("works in a form without JavaScript: without onChange the first choice is only a default", () => {
    const html = renderToStaticMarkup(<TimeSlotGroup name="start" legend="Uhrzeit" periods={PERIODS} value="2027-03-10T08:00:00Z" />);
    expect(html).toMatch(/name="start" checked="" value="2027-03-10T08:00:00Z"/);
    expect(html).not.toContain("onChange");
  });

  it('in tone="creator" chooses with the accent, the edge and the creator radius', () => {
    const html = renderToStaticMarkup(<TimeSlotGroup tone="creator" name="start" legend="Uhrzeit" periods={PERIODS} value="2027-03-10T08:00:00Z" onChange={() => undefined} />);
    expect(html).toContain("has-checked:border-creator-accent-edge has-checked:bg-creator-accent has-checked:text-creator-accent-fg");
    expect(html).toContain("rounded-creator-button");
    expect(html).toContain("border-creator-line text-creator-fg-muted");
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:primary|selected|fg|line|line-input|surface-elevated)\b/);
  });
});

describe("Stepper and SelectionSummary", () => {
  const steps = ["Leistung", "Zeit", "Angaben"];
  it("is an <ol> of labels only, the current step aria-current, done steps with a check and a word", () => {
    const html = renderToStaticMarkup(<Stepper label="Fortschritt" steps={steps} current={1} doneLabel="erledigt" />);
    expect(html).toMatch(/^<ol aria-label="Fortschritt"/);
    expect([...html.matchAll(/<li /g)]).toHaveLength(3);
    expect([...html.matchAll(/aria-current="step"/g)]).toHaveLength(1);
    expect(/<li aria-current="step"[^>]*>.*?<\/li>/.exec(html)?.[0]).toContain("Zeit");
    const first = /<li [^>]*>.*?<\/li>/.exec(html)?.[0] ?? "";
    expect(first).toContain("<svg");
    expect(first).toContain('<span class="sr-only"> (erledigt)</span>');
    expect(html).not.toMatch(/<a |<button|>\s*[123]\s*</);
  });

  it("draws the current step with a 2 px ring and the next ones with 1 px, so the state is not colour alone", () => {
    const html = renderToStaticMarkup(<Stepper label="Fortschritt" steps={steps} current={1} doneLabel="erledigt" />);
    const rings = [...html.matchAll(/<span aria-hidden="true" class="(flex size-icon-md[^"]*)"/g)].map(([, classes]) => classes ?? "");
    expect(rings[1]).toMatch(/\bborder-emphasis\b/);
    expect(rings[2]).toMatch(/(?:^| )border(?: |$)/);
    expect(rings[2]).not.toMatch(/border-emphasis/);
  });

  it("keeps the chosen item and its action outside the list, as a link that needs no JavaScript", () => {
    const html = renderToStaticMarkup(
      <div>
        <Stepper label="Fortschritt" steps={steps} current={1} doneLabel="erledigt" />
        <SelectionSummary label="Gewählt" value="Brasilianische Lymphdrainage" action={{ label: "Ändern", accessibleLabel: "Leistung ändern", href: "?step=1" }} />
      </div>,
    );
    const list = /<ol.*<\/ol>/.exec(html)?.[0] ?? "";
    expect(list).not.toContain("Lymphdrainage");
    expect(html).toMatch(/<\/ol><div[^>]*><p class="line-clamp-2[^"]*"><span class="sr-only">Gewählt: <\/span>Brasilianische Lymphdrainage<\/p><a href="\?step=1" aria-label="Leistung ändern"/);
    expect(html).toMatch(/class="[^"]*\btext-link\b[^"]*\bhover:text-link-hover\b/);
  });

  it("below 360 px (xs) shows only the current label; with four steps or more below 640 px (sm), in either tone", () => {
    const labels = (html: string) => [...html.matchAll(/<li (aria-current="step" )?class="[^"]*"><span aria-hidden="true"[^>]*>.*?<\/span><span class="([^"]*)"/g)].map(([, current, classes]) => ({ current: Boolean(current), classes: classes ?? "" }));
    const three = labels(renderToStaticMarkup(<Stepper label="Fortschritt" steps={steps} current={1} doneLabel="erledigt" />));
    expect(three).toHaveLength(3);
    for (const label of three) {
      expect(label.classes).not.toMatch(/max-sm:sr-only/);
      if (label.current) expect(label.classes).not.toMatch(/sr-only/);
      else expect(label.classes).toMatch(/(?:^| )max-xs:sr-only(?: |$)/);
    }
    // "Buchungen einrichten" (the dashboard's tone): "Leistung Ort Zeiten Rechtliches" needs some 380 px.
    for (const tone of ["default", "creator"] as const) {
      const four = labels(renderToStaticMarkup(<Stepper tone={tone} label="Buchungen einrichten" steps={["Leistung", "Ort", "Zeiten", "Rechtliches"]} current={2} doneLabel="erledigt" />));
      expect(four).toHaveLength(4);
      for (const label of four) {
        expect(label.classes).not.toMatch(/max-xs:sr-only/);
        if (label.current) expect(label.classes).not.toMatch(/sr-only/);
        else expect(label.classes).toMatch(/(?:^| )max-sm:sr-only(?: |$)/);
      }
    }
  });

  it("never lets a step get narrower than its mark, label and line, so a label cannot run into the next mark", () => {
    const html = renderToStaticMarkup(<Stepper label="Buchungen einrichten" steps={["Leistung", "Ort", "Zeiten", "Rechtliches"]} current={0} doneLabel="erledigt" />);
    const items = [...html.matchAll(/<li (?:aria-current="step" )?class="([^"]*)"/g)].map(([, classes]) => classes ?? "");
    expect(items).toHaveLength(4);
    for (const classes of items) {
      expect(classes).toMatch(/(?:^| )min-w-min(?: |$)/);
      expect(classes).not.toMatch(/(?:^| )min-w-0(?: |$)/);
    }
  });

  it('in tone="creator" uses the creator roles', () => {
    const html = renderToStaticMarkup(<Stepper tone="creator" label="Fortschritt" steps={steps} current={2} doneLabel="erledigt" />);
    expect(html).toContain("bg-creator-accent text-creator-accent-fg");
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:primary|fg|line-input)\b/);
  });
});

describe("Combobox", () => {
  const options = [
    { value: "cairo", label: "القاهرة", keywords: ["Kairo", "Cairo"] },
    { value: "alex", label: "الإسكندرية", keywords: ["Alexandria"] },
    { value: "munich", label: "München", keywords: ["Munich"] },
  ];

  it("is an APG combobox: a field that controls a listbox, the list closed at first", () => {
    const html = renderToStaticMarkup(<Combobox label="Stadt" options={options} value={undefined} onValueChange={() => undefined} emptyLabel="Nichts gefunden" resultsLabel={(n) => `${String(n)} Treffer`} />);
    expect(html).toMatch(/<input id="([^"]+)" role="combobox" aria-expanded="false" aria-controls="\1-list" aria-autocomplete="list"/);
    expect(html).toMatch(/<div id="[^"]+-list" role="listbox" aria-label="Stadt" hidden=""/);
    expect(html).toMatch(/<label for="[^"]+" class="[^"]*">Stadt<\/label>/);
  });

  it("shows the chosen option's name in the field and sends its value with a form", () => {
    const html = renderToStaticMarkup(<Combobox name="city" label="Stadt" options={options} value="munich" onValueChange={() => undefined} emptyLabel="-" resultsLabel={String} />);
    expect(html).toContain('value="München"');
    expect(html).toContain('<input type="hidden" name="city" value="munich"/>');
  });

  it("finds with the palette's filter and folds Arabic spellings: hamza, alef forms, ta marbuta, ya, digits", () => {
    expect(normalizeQuery("الأسكندرية")).toBe(normalizeQuery("الاسكندريه"));
    expect(normalizeQuery("مصطفى")).toBe(normalizeQuery("مصطفي"));
    expect(normalizeQuery("مَدْرَسَة")).toBe("مدرسه");
    expect(normalizeQuery("كـتـاب")).toBe("كتاب");
    expect(normalizeQuery("٢٠٢٧ ۱۹")).toBe("2027 19");
    expect(normalizeQuery("Über")).toBe("uber");
    expect(filterCommands(options, "الاسكندريه").map((o) => o.value)).toEqual(["alex"]);
    expect(filterCommands(options, "muen").map((o) => o.value)).toEqual([]);
    expect(filterCommands(options, "munchen").map((o) => o.value)).toEqual(["munich"]);
    expect(filterCommands(options, "kairo").map((o) => o.value)).toEqual(["cairo"]);
  });
});

describe("AddToCalendar and the menu's links", () => {
  it("is a secondary button with the add-to-calendar glyph that opens a menu", () => {
    const html = renderToStaticMarkup(<AddToCalendar label="Zum Kalender hinzufügen" items={[{ label: "Google Kalender", href: "https://calendar.example/render" }]} />);
    expect(html).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*>/);
    expect(html).toContain("Zum Kalender hinzufügen");
    expect(html).toContain("lucide-calendar-plus");
  });

  it("a menu item with an address is a link, opened in a new tab without a referrer when it is external", () => {
    // Radix draws the list only when open; read the rows from the source instead.
    const menu = code("menu.tsx");
    expect(menu).toMatch(/<a href=\{item\.href\} \{\.\.\.\(item\.external \? \{ target: "_blank", rel: "noopener noreferrer" \} : \{\}\)\}>/);
    expect(renderToStaticMarkup(<Menu trigger={<button type="button">x</button>} items={[{ label: "a", href: "#a" }]} tone="creator" />)).toContain('aria-haspopup="menu"');
    expect(icons.addToCalendar).toBeDefined();
  });
});
