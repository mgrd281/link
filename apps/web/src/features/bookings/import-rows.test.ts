import type { Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { CATALOG_C } from "@/features/examples/catalog-c";
import { CATALOG_E } from "@/features/examples/catalog-e";
import { CATALOG_F } from "@/features/examples/catalog-f";
import { chiliDe } from "@/features/previews/chili";

import { importRows, readPart, readRow, replaceRowsWithBlock, serviceTitle } from "./import-rows";

/* "Aus deiner Seite übernehmen" (ADR 0110 §14): tested on Chili's six rows, Moritz, Mira and Sarah, as the ADR names. */

const page = (catalog: Record<string, Page>, slug: string): Page => {
  const found = catalog[slug];
  if (!found) throw new Error(`no example ${slug}`);
  return found;
};

describe("importRows", () => {
  it("reads Chili's six massages with their lengths, prices and places", () => {
    const { services, replaceable } = importRows(chiliDe);
    const titles = services.map((service) => service.title);
    expect(titles).toEqual([
      "Klassische Ganzkörpermassage",
      "Rücken, Nacken & Schultern",
      "Hot-Stone-Massage",
      "Lomi-Lomi-Massage",
      "Brasilianische Lymphmassage – Wellness",
      "Lymphdrainage-Massage – Wellness",
    ]);
    const [classic, back, hotStone, lomi, brazil, lymph] = services;
    // One length per line, its home visit beside it ("60 Min. · 69 € · Hausbesuch 99 €"): the visit takes its line's length.
    expect(classic?.options).toEqual([
      { minutes: 60, place: null, priceMode: "fixed", priceCents: 6900 },
      { minutes: 60, place: "visit", priceMode: "fixed", priceCents: 9900 },
      { minutes: 90, place: null, priceMode: "fixed", priceCents: 8900 },
      { minutes: 90, place: "visit", priceMode: "fixed", priceCents: 11900 },
    ]);
    expect(back?.options).toEqual([
      { minutes: 30, place: null, priceMode: "fixed", priceCents: 3900 },
      { minutes: 30, place: "visit", priceMode: "fixed", priceCents: 9900 },
      { minutes: 60, place: null, priceMode: "fixed", priceCents: 6900 },
      { minutes: 60, place: "visit", priceMode: "fixed", priceCents: 9900 },
    ]);
    // No length on the row: asked in the setup. "nur im Studio" holds for the whole row.
    expect(hotStone?.options).toEqual([
      { minutes: null, place: "studio", priceMode: "fixed", priceCents: 9900 },
      { minutes: 90, place: "studio", priceMode: "fixed", priceCents: 12_900 },
    ]);
    expect(lomi?.options).toEqual([
      { minutes: 60, place: "studio", priceMode: "fixed", priceCents: 7900 },
      { minutes: 90, place: "studio", priceMode: "fixed", priceCents: 10900 },
    ]);
    expect(brazil?.options).toEqual([
      { minutes: null, place: null, priceMode: "fixed", priceCents: 9900 },
      { minutes: null, place: "visit", priceMode: "fixed", priceCents: 12000 },
    ]);
    expect(lymph?.options).toEqual([
      { minutes: null, place: "studio", priceMode: "fixed", priceCents: 9900 },
      { minutes: 90, place: "studio", priceMode: "fixed", priceCents: 10900 },
    ]);
    expect(services.every((service) => service.currency === "EUR")).toBe(true);
    // The hero's booking row ("Studio oder Hausbesuch") and the call row's opening hours name no length and no price.
    expect(services.some((service) => service.blockId === "booking" || service.blockId === "call-hours")).toBe(false);
    // The six rows under "Massagen & Preise" (a film and its caption between them and the header) can make way for the block.
    expect(replaceable?.header).toBe("Massagen & Preise");
    expect(replaceable?.ids).toEqual(services.map((service) => service.blockId));
  });

  it("reads Moritz's first consultation: 30 minutes by video, 90 € flat", () => {
    const { services } = importRows(page(CATALOG_E, "moritz-albrecht"));
    expect(services[0]).toEqual(expect.objectContaining({ title: "Erstberatung", options: [{ minutes: 30, place: "video", priceMode: "fixed", priceCents: 9000 }] }));
    // His contract check names a price and no length: the setup asks for the length.
    expect(services[1]).toEqual(expect.objectContaining({ title: "Arbeitsvertrag prüfen lassen", options: [{ minutes: null, place: null, priceMode: "fixed", priceCents: 19000 }] }));
    expect(services).toHaveLength(2);
  });

  it("reads Mira's session as one option online and one in Lisbon, its price still to be asked", () => {
    const { services } = importRows(page(CATALOG_F, "mira-sol"));
    expect(services).toEqual([
      expect.objectContaining({
        title: "1:1 session",
        options: [
          { minutes: 50, place: "video", priceMode: "fixed", priceCents: null },
          { minutes: 50, place: "studio", priceMode: "fixed", priceCents: null },
        ],
      }),
    ]);
  });

  it("reads Sarah's free 30-minute video call", () => {
    const { services } = importRows(page(CATALOG_C, "sarah-neumann"));
    expect(services).toEqual([expect.objectContaining({ title: "Kennenlerngespräch", options: [{ minutes: 30, place: "video", priceMode: "free", priceCents: null }] })]);
  });

  it("leaves a page without such rows empty, and never reads the derived action", () => {
    expect(importRows({ blocks: [] })).toEqual({ services: [], replaceable: null });
    const derived = importRows({ blocks: [{ id: "booking-action", type: "link", visible: true, highlight: false, title: "Termin buchen", subtitle: "30 Min. · 20 €", url: "/x/termin" }] });
    expect(derived.services).toEqual([]);
  });
});

describe("the parts of a second line", () => {
  it("reads lengths in minutes and hours, prices before and after the number, and free or on request", () => {
    expect(readPart("1 Std. 80 €")).toEqual({ minutes: 60, price: { mode: "fixed", cents: 8000, currency: "EUR" }, places: [] });
    expect(readPart("1,5 h ab 120 €")).toEqual({ minutes: 90, price: { mode: "from", cents: 12000, currency: "EUR" }, places: [] });
    expect(readPart("£45")).toEqual({ minutes: null, price: { mode: "fixed", cents: 4500, currency: "GBP" }, places: [] });
    expect(readPart("kostenlos").price?.mode).toBe("free");
    expect(readPart("Preis auf Anfrage").price?.mode).toBe("on_request");
    expect(readPart("telefonisch").places).toEqual(["phone"]);
    expect(readPart("Hausbesuch in Hamburg").places).toEqual(["visit"]);
  });

  it("takes only an exact price or a free one from a row, and leaves every other amount open", () => {
    const prices = (subtitle: string) => readRow(subtitle)?.options.map((option) => [option.priceMode, option.priceCents]);
    expect(prices("60 Min. · ab 120 €")).toEqual([["fixed", null]]);
    expect(prices("60 Min. · auf Anfrage")).toEqual([["fixed", null]]);
    expect(prices("60 Min. im Studio")).toEqual([["fixed", null]]);
    expect(prices("60 Min. · 90 €")).toEqual([["fixed", 9000]]);
    expect(prices("60 Min. · kostenlos")).toEqual([["free", null]]);
    // A row that names nothing but "on request" is no service.
    expect(readRow("Preis auf Anfrage")).toBeNull();
  });

  it("keeps the asking verb out of the title", () => {
    expect(serviceTitle("Erstberatung buchen")).toBe("Erstberatung");
    expect(serviceTitle("Book a 1:1 session")).toBe("1:1 session");
    expect(serviceTitle("Design-Sprechstunde buchen")).toBe("Design-Sprechstunde");
  });

  it("gives a place's own price its line's length, and on one line the row's first length", () => {
    expect(readRow("30 Min. 39 € · 60 Min. 69 € · Hausbesuch 99 €")?.options).toEqual([
      { minutes: 30, place: null, priceMode: "fixed", priceCents: 3900 },
      { minutes: 60, place: null, priceMode: "fixed", priceCents: 6900 },
      { minutes: 30, place: "visit", priceMode: "fixed", priceCents: 9900 },
    ]);
    expect(readRow("30 Min. · 39 €\n60 Min. · 69 € · Hausbesuch 99 €")?.options).toEqual([
      { minutes: 30, place: null, priceMode: "fixed", priceCents: 3900 },
      { minutes: 60, place: null, priceMode: "fixed", priceCents: 6900 },
      { minutes: 60, place: "visit", priceMode: "fixed", priceCents: 9900 },
    ]);
  });

  it("names nothing for opening hours or a phone number", () => {
    expect(readRow("Anrufen · Mo–Sa 9–13 und 14–20 Uhr")).toBeNull();
    expect(readRow("+49 40 1234567")).toBeNull();
  });
});

describe("replaceRowsWithBlock", () => {
  it("puts one booking block where the first row stood and drops the rows", () => {
    const { replaceable } = importRows(chiliDe);
    const ids = replaceable?.ids ?? [];
    const next = replaceRowsWithBlock(chiliDe, ids, "booking-1");
    const at = chiliDe.blocks.findIndex((block) => block.id === ids[0]);
    expect(next.blocks[at]).toEqual({ id: "booking-1", type: "booking", visible: true, highlight: false });
    expect(next.blocks.filter((block) => ids.includes(block.id))).toEqual([]);
    expect(next.blocks.length).toBe(chiliDe.blocks.length - ids.length + 1);
    expect(replaceRowsWithBlock(chiliDe, ["nope"], "x")).toBe(chiliDe);
  });
});
