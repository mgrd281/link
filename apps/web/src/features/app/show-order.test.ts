import { describe, expect, it } from "vitest";

import { byDate, showMissing, ticketLabel } from "./show-order";

// The Events editor's long list (ADR 0096): "Sort by date" puts 100 shows in order in one tap, a
// folded show pasted as a ticket link is told apart by its address, and a folded show with a problem
// says what it still needs.

describe("byDate", () => {
  it("orders by date, then time", () => {
    const shows = [
      { date: "2027-03-10", time: "20:00" },
      { date: "2027-01-03" },
      { date: "2027-03-10", time: "15:00" },
      { date: "2026-12-31", time: "23:30" },
    ];
    expect(byDate(shows)).toEqual([3, 1, 2, 0]);
  });

  it("puts a show without a time after the timed ones of its day, keeping ties in their order", () => {
    const shows = [{ date: "2027-05-01" }, { date: "2027-05-01", time: "19:30" }, { date: "2027-05-01" }, { date: "2027-05-01", time: "19:30" }];
    expect(byDate(shows)).toEqual([1, 3, 0, 2]);
  });

  it("puts undated shows last, in the order they had", () => {
    const shows = [{ date: "" }, { date: "2027-02-01" }, { date: "", time: "08:00" }, { date: "2027-01-01" }, { date: "" }];
    expect(byDate(shows)).toEqual([3, 1, 0, 2, 4]);
  });

  it("counts a date that is no real day as undated", () => {
    const shows = [{ date: "2027-02-30" }, { date: "2027-5-1" }, { date: "2027-06-01" }, { date: "morgen" }];
    expect(byDate(shows)).toEqual([2, 0, 1, 3]);
  });

  it("counts a time the schema would refuse as no time", () => {
    expect(byDate([{ date: "2027-05-01", time: "25:00" }, { date: "2027-05-01", time: "21:00" }])).toEqual([1, 0]);
  });

  it("answers a permutation of every index, also for an empty list", () => {
    const shows = Array.from({ length: 100 }, (_, index) => ({ date: index % 7 === 0 ? "" : `2027-${String((index % 12) + 1).padStart(2, "0")}-${String((index % 28) + 1).padStart(2, "0")}` }));
    const order = byDate(shows);
    expect([...order].sort((a, b) => a - b)).toEqual(shows.map((_, index) => index));
    const dated = order.map((index) => shows[index]!.date).filter(Boolean);
    expect(dated).toEqual([...dated].sort());
    expect(byDate([])).toEqual([]);
  });
});

describe("ticketLabel", () => {
  it("names a ticket by host and path, without www. and the closing slash", () => {
    expect(ticketLabel("https://www.eventim.de/event/x-12/")).toBe("eventim.de/event/x-12");
    expect(ticketLabel("https://tickets.example.com/shows/leipzig?ref=page#top")).toBe("tickets.example.com/shows/leipzig");
    expect(ticketLabel("http://example.org/")).toBe("example.org");
    expect(ticketLabel("https://example.org/k%C3%B6ln")).toBe("example.org/köln");
  });

  it("is null for something that is no web address", () => {
    expect(ticketLabel("eventim.de/event/x-12")).toBeNull();
    expect(ticketLabel("")).toBeNull();
    expect(ticketLabel("mailto:tickets@example.com")).toBeNull();
  });
});

describe("showMissing", () => {
  it("says what a show still needs: its date, its city or both", () => {
    expect(showMissing({ "items.2.date": "required" }, 2)).toBe("date");
    expect(showMissing({ "items.2.city": "required" }, 2)).toBe("city");
    expect(showMissing({ "items.2.date": "invalid", "items.2.city": "required" }, 2)).toBe("both");
  });

  it("says another problem in general words", () => {
    expect(showMissing({ "items.4.url": "url" }, 4)).toBe("other");
  });

  it("is null for a show without a problem, and does not mix up shows 1 and 10", () => {
    const errors = { "items.10.date": "required", "items.10.city": "required", items: "limits.eventsTooMany", title: "tooLong" };
    expect(showMissing(errors, 1)).toBeNull();
    expect(showMissing(errors, 10)).toBe("both");
    expect(showMissing({}, 0)).toBeNull();
  });
});
