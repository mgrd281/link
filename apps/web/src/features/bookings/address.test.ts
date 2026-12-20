import type { Block, Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { creatorKey, readCreatorKey } from "@/lib/creator-language";
import { bookingRewrite, creatorRewrite } from "@/lib/creator-path";

import { bookingAddressAnswer, flowAddress, movedProject, readBookingKey } from "./address";

const NOW = new Date("2026-12-20T12:00:00Z");

describe("the booking flow's key (ADR 0110 §2)", () => {
  it("reads the name alone and the name with one of the site's languages", () => {
    expect(readBookingKey("mila")).toEqual({ username: "mila", language: null });
    expect(readBookingKey("mila~en")).toEqual({ username: "mila", language: "en" });
    expect(readBookingKey("mila-aurel~ar")).toEqual({ username: "mila-aurel", language: "ar" });
    expect(readBookingKey("mila%7Ede")).toEqual({ username: "mila", language: "de" });
  });

  it("refuses what the proxy never writes for it: a visitor's ranking, other languages, invalid names", () => {
    for (const key of ["mila~~en-de", "mila~~en", "mila~fr", "mila~", "Mila~en", "mi", "mi~en", "mila~en~de", "%E0%A4%A", "-mila"]) {
      expect(readBookingKey(key), key).toBeNull();
    }
  });

  it("is the key every creator route reads: one parser, the same keys (ADR 0124's grammar)", () => {
    for (const key of ["mila", "mila~de", "mila~en", "mila~ar"]) {
      const read = readCreatorKey(key);
      expect(read, key).not.toBeNull();
      expect(creatorKey(read!.username, read!.ask)).toBe(key);
      const booking = readBookingKey(key);
      expect(booking?.username, key).toBe(read!.username);
      expect(booking?.language, key).toBe(read!.ask.kind === "fixed" ? read!.ask.language : null);
    }
    // The ranking form is a creator key, but never a booking one.
    expect(readCreatorKey("mila~~ar-en")).toEqual({ username: "mila", ask: { kind: "accept", ranking: ["ar", "en"] } });
    expect(readBookingKey("mila~~ar-en")).toBeNull();
  });

  it("reads back what the proxy writes, with the language a ?lang= named", () => {
    for (const [search, key, language] of [
      ["", "mila", null],
      ["?lang=en", "mila~en", "en"],
      ["?lang=ar&service=s1", "mila~ar", "ar"],
      ["?lang=fr", "mila", null],
    ] as const) {
      const path = bookingRewrite("mila", "termin", search);
      const written = /^\/b\/([^/?]+)/.exec(path)?.[1];
      expect(written, search).toBe(key);
      expect(readBookingKey(written ?? ""), search).toEqual({ username: "mila", language });
    }
  });
});

describe("what /<username>/termin and /termine answer (ADR 0110 §1, the old project address)", () => {
  const combos = (bookings: boolean, segment: "termin" | "termine", moved: string | null, offer: boolean) => bookingAddressAnswer({ bookings, segment, moved, offer });

  it("flag off: a project renamed from the word answers 308 to it, else the 404, whatever the offer", () => {
    for (const segment of ["termin", "termine"] as const) {
      for (const offer of [false, true]) {
        expect(combos(false, segment, "beratung", offer)).toEqual({ kind: "moved", slug: "beratung" });
        expect(combos(false, segment, null, offer)).toEqual({ kind: "missing" });
      }
    }
  });

  it("flag on, termine: as with the flag off (the flow lives at termin only)", () => {
    for (const offer of [false, true]) {
      expect(combos(true, "termine", "beratung", offer)).toEqual({ kind: "moved", slug: "beratung" });
      expect(combos(true, "termine", null, offer)).toEqual({ kind: "missing" });
    }
  });

  it("flag on, termin: a renamed project only while there is no offer; with an offer the flow wins", () => {
    expect(combos(true, "termin", "beratung", false)).toEqual({ kind: "moved", slug: "beratung" });
    expect(combos(true, "termin", "beratung", true)).toEqual({ kind: "flow" });
    expect(combos(true, "termin", null, true)).toEqual({ kind: "flow" });
    // No offer and nothing renamed: the flow, which then says bookings are not possible right now (ADR 0110 §8).
    expect(combos(true, "termin", null, false)).toEqual({ kind: "flow" });
  });
});

describe("the renamed project", () => {
  const project = (id: string, slug: string, extra: Record<string, unknown> = {}) => ({ id, type: "project", title: slug, slug, visible: true, highlight: false, ...extra }) as unknown as Block;
  const page = (blocks: Block[]): Page => ({ profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks });

  it("is the active project whose earlier addresses (`was`) list the word", () => {
    expect(movedProject(page([project("a", "termin-2", { was: ["termin"] })]), "termin", NOW)).toBe("termin-2");
    expect(movedProject(page([project("a", "termine-2", { was: ["alt", "termine"] })]), "termine", NOW)).toBe("termine-2");
    expect(movedProject(page([project("a", "termin-2", { was: ["termin"] })]), "termine", NOW)).toBeNull();
    expect(movedProject(page([]), "termin", NOW)).toBeNull();
  });

  it("is none when that project is hidden or scheduled out: its old address says not found like any other", () => {
    expect(movedProject(page([project("a", "termin-2", { was: ["termin"], visible: false })]), "termin", NOW)).toBeNull();
    expect(movedProject(page([project("a", "termin-2", { was: ["termin"], schedule: { from: "2027-01-01T00:00:00Z" } })]), "termin", NOW)).toBeNull();
  });
});

describe("the flow's address in a language", () => {
  it("keeps the query, replaces any language and names the new one last", () => {
    expect(flowAddress("mila", "ar", {})).toBe("/mila/termin?lang=ar");
    expect(flowAddress("mila", "en", { service: "s1", minutes: "60", lang: "fr" })).toBe("/mila/termin?service=s1&minutes=60&lang=en");
    expect(flowAddress("mila", "ar", { place: ["p1", "p2"], day: undefined })).toBe("/mila/termin?place=p1&place=p2&lang=ar");
  });

  it("is what the proxy maps back to the key with that language and the same query", () => {
    const address = new URL(flowAddress("mila", "ar", { service: "s1" }), "http://localhost");
    expect(creatorRewrite(address.pathname, true, address.search)).toBe("/b/mila~ar?service=s1");
  });
});
