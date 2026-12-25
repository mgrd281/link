import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { addMenu, ALL_ENTRY_KEYS, entryKey, filterMenu, matchesQuery, searchText, type AddEntry } from "./add-search";

/** D-15: the Add sheet's search, as the sheet runs it (name, card line, search words), in each language. */
const LOCALES = { de, en, ar } as const;
type Locale = keyof typeof LOCALES;

const words = (locale: Locale) => (entry: AddEntry): string[] => {
  const messages = LOCALES[locale];
  const key = entryKey(entry);
  const name = entry.type ? messages.dashboard.types[entry.type] : messages.app.add.presets[entry.preset];
  return [name, messages.app.add.desc[key], messages.app.add.keywords[key]];
};

const found = (locale: Locale, query: string, kind?: string, signUps = true, bookings = false) =>
  filterMenu(addMenu(kind, signUps, bookings), query, words(locale)).flatMap((group) => group.entries.map(entryKey));

describe("the Add sheet's entries", () => {
  it("are every type once, plus the presets, in the sheet's groups (26 in the demo with bookings on)", () => {
    const all = addMenu(undefined, true, true).flatMap((group) => group.entries.map(entryKey));
    expect(all).toHaveLength(26);
    expect(new Set(all).size).toBe(26);
    expect(new Set(all)).toEqual(new Set(ALL_ENTRY_KEYS));
  });

  it("offer the booking block under Sell & events right after the tour dates, and only while bookings are on (SA-7)", () => {
    const sell = (bookings: boolean) => addMenu(undefined, true, bookings).find((group) => group.key === "sell")?.entries.map(entryKey);
    expect(sell(true)).toEqual(["product", "events", "booking", "app", "repo", "brands"]);
    expect(sell(false)).not.toContain("booking");
    for (const kind of [undefined, "business", "coach", "lawyer", "music"])
      expect(addMenu(kind, true, false).flatMap((group) => group.entries.map(entryKey)), String(kind)).not.toContain("booking");
  });

  it("leave out the sign-up block wherever it could take no sign-ups (real accounts while the fan list is off, ADR 0122)", () => {
    const off = addMenu(undefined, false).flatMap((group) => group.entries.map(entryKey));
    expect(off).toHaveLength(24);
    expect(off).not.toContain("newsletter");
    expect(addMenu(undefined, true).flatMap((group) => group.entries.map(entryKey))).toContain("newsletter");
  });

  it("each have search words in German, English and Arabic", () => {
    for (const locale of ["de", "en", "ar"] as const)
      for (const key of ALL_ENTRY_KEYS) expect(LOCALES[locale].app.add.keywords[key].trim().length, `${locale} ${key}`).toBeGreaterThan(2);
  });
});

describe("searching the Add sheet", () => {
  it("lists everything while nothing is typed", () => {
    expect(found("de", "")).toHaveLength(25);
    expect(found("de", "   ")).toHaveLength(25);
  });

  it("finds by name and by search words in German", () => {
    expect(found("de", "video")).toEqual(expect.arrayContaining(["video"]));
    expect(found("de", "Termine")).toContain("events");
    expect(found("de", "tickets")).toContain("events");
    expect(found("de", "kundenstimmen")).toEqual(["quotes"]);
    expect(found("de", "uber mich")).toContain("about");
    expect(found("de", "shop")).toContain("product");
  });

  it("finds in English", () => {
    expect(found("en", "testimonials")).toEqual(["quotes"]);
    expect(found("en", "spotify")).toContain("music");
    expect(found("en", "clients")).toContain("clients");
  });

  it("finds in Arabic, also as people type the letters (ة or ه, with or without hamza)", () => {
    expect(found("ar", "فيديو")).toContain("video");
    expect(found("ar", "تذاكر")).toContain("events");
    expect(found("ar", "صوره")).toContain("image");
    expect(found("ar", "اراء")).toContain("quotes");
    expect(found("ar", "نشره بريديه")).toEqual(["newsletter"]);
  });

  it("finds the events block by Ticketmaster in every language (ADR 0104: tour dates come from there)", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      expect(found(locale, "Ticketmaster"), locale).toContain("events");
      expect(found(locale, "ticketmaster"), locale).toContain("events");
    }
    expect(found("de", "Tourdaten")).toContain("events");
    expect(found("en", "tour dates")).toContain("events");
    // As Arabic speakers write the name in their own letters.
    expect(found("ar", "تيكت ماستر")).toContain("events");
  });

  it("finds the booking block and the tour dates by their own words in German and Arabic (DW5)", () => {
    // "Termine" finds both "Termine & Tickets" (the tour dates) and "Terminbuchung" (the booking block).
    expect(found("de", "Termine", undefined, true, true)).toEqual(expect.arrayContaining(["events", "booking"]));
    for (const query of ["Terminbuchung", "Termin buchen", "Sprechstunde", "Kalender", "Leistungen"])
      expect(found("de", query, undefined, true, true), query).toContain("booking");
    expect(found("de", "Sprechstunde", undefined, true, true)).toEqual(["booking"]);
    expect(found("ar", "حجز", undefined, true, true)).toContain("booking");
    expect(found("ar", "عروض", undefined, true, true)).toContain("events");
    expect(found("ar", "عروض", undefined, true, true)).not.toContain("booking");
    // With bookings off the same words find no booking block (SA-7).
    expect(found("de", "Terminbuchung")).toEqual([]);
    expect(found("ar", "حجز")).not.toContain("booking");
  });

  it("needs every word of the query, and finds nothing for nonsense (the empty state)", () => {
    expect(found("de", "video tickets")).toEqual([]);
    expect(found("de", "xylophonbaustelle")).toEqual([]);
    expect(filterMenu(addMenu(undefined, true), "xylophonbaustelle", words("de"))).toEqual([]);
  });

  it("keeps the sheet's order and its groups", () => {
    const groups = filterMenu(addMenu("music", true), "a", words("de"));
    expect(groups[0]?.key).toBe("suggested");
    for (const group of groups) expect(group.entries.length).toBeGreaterThan(0);
  });
});

describe("search text", () => {
  it("folds case, accents, Arabic marks and the letters written either way", () => {
    expect(searchText("  Über  Mich ")).toBe("uber mich");
    expect(searchText("صورةٌ")).toBe("صوره");
    expect(searchText("أإآ")).toBe("ااا");
    expect(searchText("مستشفى")).toBe("مستشفي");
    expect(searchText("ســـلام")).toBe("سلام");
    expect(matchesQuery("Uber", ["Über mich"])).toBe(true);
    expect(matchesQuery("", ["anything"])).toBe(true);
  });
});
