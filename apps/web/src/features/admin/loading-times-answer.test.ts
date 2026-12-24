import { describe, expect, it } from "vitest";

import { pagesFor, rate, RATINGS, readLoadingTimes, type TimesRow } from "./loading-times-answer";

const row = (route: string, metric: "lcp" | "inp" | "cls", p75: number, samples: number, device: "all" | "mobile" = "all"): TimesRow => ({ route, device, metric, p75, samples });

describe("reading the answer of admin_web_vitals", () => {
  it("keeps the rows it can read and leaves out the others", () => {
    const good = row("/preise", "lcp", 1800, 3);
    const bad = [null, 7, { ...good, route: "preise" }, { ...good, device: "tv" }, { ...good, metric: "ttfb" }, { ...good, p75: -1 }, { ...good, p75: 1.5 }, { ...good, samples: 0 }, { ...good, samples: "3" }];
    expect(readLoadingTimes({ from: "2026-12-18", to: "2026-12-24", rows: [good, ...bad] })).toEqual({ status: "ready", rows: [good] });
  });

  it.each([null, "x", {}, { rows: {} }, []])("is no answer without a list: %j", (raw) => {
    expect(readLoadingTimes(raw)).toBeNull();
  });

  it("rates at and beside each limit", () => {
    for (const [metric, [good, fair]] of Object.entries(RATINGS) as ["lcp" | "inp" | "cls", readonly [number, number]][]) {
      expect([rate(metric, good), rate(metric, good + 1), rate(metric, fair), rate(metric, fair + 1)], metric).toEqual(["good", "fair", "fair", "poor"]);
    }
    expect(RATINGS).toEqual({ lcp: [2500, 4000], inp: [200, 500], cls: [10, 25] });
  });

  it("makes one entry per kind of page for one device: the most measured first, then by address", () => {
    const rows = [row("/b", "lcp", 100, 5), row("/a", "lcp", 100, 5), row("/c", "inp", 25, 9), row("/c", "cls", 1, 40), row("/a", "cls", 1, 90), row("/a", "lcp", 100, 70, "mobile")];
    expect(pagesFor(rows, "all").map((page) => [page.route, page.samples])).toEqual([["/c", 40], ["/a", 5], ["/b", 5]]);
    expect(pagesFor(rows, "mobile")).toEqual([{ route: "/a", samples: 70, lcp: { p75: 100, samples: 70 } }]);
    expect(pagesFor(rows, "desktop")).toEqual([]);
  });
});
