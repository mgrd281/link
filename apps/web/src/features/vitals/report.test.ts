import { describe, expect, it } from "vitest";

import { parseVitals } from "./report";

const read = (body: unknown) => parseVitals(typeof body === "string" ? body : JSON.stringify(body));

describe("a loading-time report", () => {
  it("keeps the kind of page and the values, nothing else", () => {
    expect(read({ t: "w", p: "/pricing", l: 1800, i: 75, c: 4, extra: "x" })).toEqual({ route: "/preise", lcp: 1800, inp: 75, cls: 4 });
    expect(read({ t: "w", p: "/u/*", l: 0 })).toEqual({ route: "/u/*", lcp: 0 });
    expect(read({ t: "w", p: "/app", c: 50 })).toEqual({ route: "/app", cls: 50 });
  });

  it.each([
    "",
    "not json",
    "[]",
    "null",
    { t: "v", p: "/preise", l: 100 },
    { t: "w", p: "/u/mira", l: 100 },
    { t: "w", p: "/mira", l: 100 },
    { t: "w", p: 7, l: 100 },
    { t: "w", p: "/preise" },
    { t: "w", p: "/preise", l: 1850 },
    { t: "w", p: "/preise", l: 10_100 },
    { t: "w", p: "/preise", l: -100 },
    { t: "w", p: "/preise", l: "100" },
    { t: "w", p: "/preise", l: [100] },
    { t: "w", p: "/preise", l: null },
    { t: "w", p: "/preise", l: 100, i: 30 },
    { t: "w", p: "/preise", i: 1025 },
    { t: "w", p: "/preise", c: 51 },
    { t: "w", p: "/preise", c: 1.5 },
    { t: "w", p: "/preise", l: 100, note: "x".repeat(2000) },
  ])("is not %j", (body) => {
    expect(read(body)).toBeNull();
  });
});
