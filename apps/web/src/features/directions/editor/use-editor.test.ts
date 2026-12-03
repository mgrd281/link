import type { BlockOf } from "@linkyo/blocks";
import { afterEach, describe, expect, it, vi } from "vitest";

import { blockSummary } from "./use-editor";

const label = (platform: string) => platform;
type Show = BlockOf<"events">["items"][number];
const show = (date: string, city: string): Show => ({ date, city, venue: "Halle", url: `https://tickets.example.com/${city}`, status: "onsale" });
const events = (items: Show[]): BlockOf<"events"> => ({ id: "tour", type: "events", visible: true, highlight: false, items });

// The prototype dashboards' row summaries (ADR 0097): at 2026-12-07T00:00Z the show of 2026-12-05 has ended.
describe("blockSummary of an events block", () => {
  const NOW = new Date("2026-12-07T00:00:00Z");
  const tour = events([show("2026-12-05", "Leipzig"), show("2026-12-20", "Wien"), show("2027-01-10", "Graz")]);

  afterEach(() => {
    vi.useRealTimers();
  });

  it("names the cities of the upcoming shows at the given instant", () => {
    expect(blockSummary(tour, label, NOW)).toBe("Wien, Graz");
    expect(blockSummary(tour, label, new Date("2026-11-01T00:00:00Z"))).toBe("Leipzig, Wien, Graz");
  });

  it("names every city when none is upcoming, so the row never goes blank", () => {
    expect(blockSummary(tour, label, new Date("2027-02-01T00:00:00Z"))).toBe("Leipzig, Wien, Graz");
  });

  it("keeps the list short: three cities and a count", () => {
    const many = events(["Wien", "Graz", "Linz", "Salzburg", "Bern"].map((city) => show("2026-12-20", city)));
    expect(blockSummary({ ...many, items: [show("2026-12-01", "Leipzig"), ...many.items] }, label, NOW)).toBe("Wien, Graz, Linz +2");
  });

  it("names a connected artist first, then the block's own cities (ADR 0104)", () => {
    const feed = { provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter" } as const;
    expect(blockSummary({ ...tour, feed }, label, NOW)).toBe("Nachtfalter · Wien, Graz");
    // No own show, or only a blank row: the artist alone.
    expect(blockSummary({ ...tour, feed, items: [] }, label, NOW)).toBe("Nachtfalter");
    expect(blockSummary({ ...tour, feed, items: [show("", "")] }, label, NOW)).toBe("Nachtfalter");
  });

  it("reads the clock when no instant is given", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    expect(blockSummary(tour, label)).toBe("Wien, Graz");
  });
});
