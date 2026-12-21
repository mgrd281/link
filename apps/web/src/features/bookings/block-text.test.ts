import type { BookingRow } from "@linkyo/blocks/booking";
import { describe, expect, it } from "vitest";

import { daysText, durationChip, durationsLine, placesText, rangesParts, rangeText, rowPriceText, type BlockWords } from "./block-text";

const WORDS: Record<string, string> = { free: "kostenlos", onRequest: "Preis auf Anfrage", "places.studio": "Studio", "places.visit": "Hausbesuch", "places.video": "Video", "places.phone": "Telefon" };
const words: BlockWords = (key, values) => (key === "from" ? `ab ${values?.price ?? ""}` : (WORDS[key] ?? key));
const row = (price: BookingRow["price"]): BookingRow => ({ id: "s", title: "Massage", minutes: [60, 90], price, places: ["studio", "visit"], href: "/mila/termin?service=s" });

/** ADR 0110 §7: the block's words, Latin digits and the Gregorian week in every language. */
describe("the booking block's words", () => {
  it("names durations once with their unit", () => {
    expect(durationChip("de", 60)).toEqual({ value: "60", unit: "Min." });
    expect(durationsLine("de", [30])).toBe("30 Min.");
    expect(durationsLine("de", [60, 90])).toBe("60 oder 90 Min.");
    expect(durationsLine("en", [30, 60, 90])).toBe("30, 60, or 90 min");
    expect(durationsLine("ar", [60, 90])).toMatch(/^60 أو 90 /);
    expect(durationsLine("ar", [1200])).not.toMatch(/[٠-٩]/);
  });

  it("names the lowest price, free or on request", () => {
    expect(rowPriceText("de", row({ kind: "amount", cents: 6900, currency: "EUR", from: true }), words)).toBe("ab 69\u00a0€");
    expect(rowPriceText("de", row({ kind: "amount", cents: 6950, currency: "EUR", from: false }), words)).toBe("69,50\u00a0€");
    expect(rowPriceText("en", row({ kind: "amount", cents: 6900, currency: "EUR", from: false }), words)).toBe("€69");
    expect(rowPriceText("ar", row({ kind: "amount", cents: 6900, currency: "EUR", from: false }), words)).not.toMatch(/[٠-٩]/);
    expect(rowPriceText("de", row({ kind: "free" }), words)).toBe("kostenlos");
    expect(rowPriceText("de", row({ kind: "request" }), words)).toBe("Preis auf Anfrage");
  });

  it("joins the kinds of place with or", () => {
    expect(placesText("de", ["studio", "visit"], words)).toBe("Studio oder Hausbesuch");
    expect(placesText("de", ["video"], words)).toBe("Video");
  });

  it("names the week's days and ranges", () => {
    expect(daysText("de", { from: 1, to: 5 })).toBe("Mo–Fr");
    expect(daysText("de", { from: 6, to: 6 })).toBe("Sa");
    expect(daysText("en", { from: 1, to: 6 })).toBe("Mon–Sat");
    expect(daysText("ar", { from: 1, to: 5 })).toBe("الاثنين–الجمعة");
    expect(rangeText([540, 780])).toBe("9–13");
    expect(rangeText([570, 1440])).toBe("9:30–24");
    const parts = rangesParts("de", 2);
    expect(parts.map((part) => (part.kind === "range" ? `#${String(part.index)}` : part.value)).join("")).toBe("#0 und #1");
    expect(rangesParts("ar", 2).filter((part) => part.kind === "range")).toHaveLength(2);
  });
});
