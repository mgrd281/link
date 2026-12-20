import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BEGIN, END, expectedTestFile, TEST_FILE } from "../../../scripts/bookings-fixtures.mjs";

describe("pgTAP checks SQL against the engine's fixtures (scripts/bookings-fixtures.mjs)", () => {
  const current = readFileSync(TEST_FILE, "utf8");

  it("bookings.test.sql holds the rows the fixtures make (run the script after changing a fixture)", () => {
    expect(current === expectedTestFile(), "node apps/web/scripts/bookings-fixtures.mjs").toBe(true);
  });

  it("one row per zone case, offset and state", () => {
    const block = current.slice(current.indexOf(BEGIN), current.indexOf(END));
    expect(block.match(/'zones\.json: /g)?.length).toBeGreaterThanOrEqual(60);
    expect(block.match(/'holidays\.json: DE-[A-Z]{2}, 2026–2035/g)).toHaveLength(16);
  });
});
