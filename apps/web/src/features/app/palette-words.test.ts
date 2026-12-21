import { filterCommands } from "@linkyo/ui";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/*
 * The ⌘K palette's places, as command-palette.tsx builds them (label: the nav word, keywords: app.palette.words.*), and
 * the search the palette runs over them (filterCommands): "buchung" opens Buchungen, "agentur" does not (plan B6
 * item 5, DW5). The media kit's agency bookings keep their own words.
 */
const LOCALES = { de, en, ar } as const;
const PLACES = ["page", "design", "analytics", "bookings", "mediaKit"] as const;

const places = (locale: keyof typeof LOCALES) => {
  const { nav, palette } = LOCALES[locale].app;
  return PLACES.map((key) => ({ id: key, label: nav[key], keywords: [palette.words[key]] }));
};
const first = (locale: keyof typeof LOCALES, query: string) => filterCommands(places(locale), query)[0]?.id;
const all = (locale: keyof typeof LOCALES, query: string) => filterCommands(places(locale), query).map((command) => command.id);

describe("the palette's words for Buchungen", () => {
  it("open Buchungen first for its own words in every language", () => {
    expect(first("de", "buchung")).toBe("bookings");
    expect(first("de", "Termin buchen")).toBe("bookings");
    expect(first("de", "anfragen")).toBe("bookings");
    expect(first("en", "booking")).toBe("bookings");
    expect(first("en", "appointment")).toBe("bookings");
    expect(first("ar", "حجز")).toBe("bookings");
    expect(first("ar", "الحجوزات")).toBe("bookings");
  });

  it("never answer the media kit's words: no Agentur, agency or brand deal", () => {
    for (const locale of ["de", "en", "ar"] as const) expect(LOCALES[locale].app.palette.words.bookings, locale).not.toMatch(/agentur|agency|وكال/i);
    expect(all("de", "agentur")).not.toContain("bookings");
    expect(all("en", "agency")).not.toContain("bookings");
    expect(all("de", "kooperationen")).toEqual(["mediaKit"]);
  });
});
