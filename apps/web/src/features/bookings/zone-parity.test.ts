import { describe, expect, it } from "vitest";

import { aliasTargets, firstDifference, nodeTransitions, offeredZones } from "../../../scripts/check-zone-parity.mjs";
import zonesFixture from "./__fixtures__/zones.json";
import { ZONE_NAMES } from "./zone-names";
import { ZONE_ALIASES } from "./zones";

/** The Node half of scripts/check-zone-parity.mjs (the script compares it with booking_zone_offsets on the local stack). */
describe("zone parity, Node's side (ADR 0110 §6, EG14)", () => {
  it("reads exactly the zones zone-names.ts offers and the primary names zones.ts stores", () => {
    expect(offeredZones()).toEqual(ZONE_NAMES.map((zone) => zone.id));
    expect(aliasTargets()).toEqual(Object.values(ZONE_ALIASES));
  });

  it("lists Berlin's offsets for 400 days from 20 December 2026 as booking_zone_offsets does", () => {
    expect(nodeTransitions("Europe/Berlin", Date.parse("2026-12-20T00:00:00Z"), 400)).toEqual([
      { at: Date.parse("2026-12-20T00:00:00Z"), offset: 60 },
      { at: Date.parse("2027-03-28T01:00:00Z"), offset: 120 },
      { at: Date.parse("2027-10-31T01:00:00Z"), offset: 60 },
    ]);
  });

  it("finds Lord Howe's half-hour changes and agrees with every fixture offset", () => {
    const rows = nodeTransitions("Australia/Lord_Howe", Date.parse("2027-01-01T00:00:00Z"), 365);
    expect(rows.map((row) => row.offset)).toEqual([660, 630, 660]);
    for (const row of zonesFixture.offsets) {
      const from = Date.parse(row.at) - 86_400_000;
      const list = nodeTransitions(row.zone, from, 2);
      const current = list.filter((entry) => entry.at <= Date.parse(row.at)).at(-1);
      expect(current?.offset, `${row.zone} ${row.at}`).toBe(row.offset);
    }
  });

  it("names the first difference", () => {
    const node = [{ at: 0, offset: 60 }, { at: 1000, offset: 120 }];
    expect(firstDifference(node, node)).toBeNull();
    expect(firstDifference(node, [{ at: 0, offset: 60 }, { at: 2000, offset: 120 }])).toBe("Node 1970-01-01T00:00:01.000Z 120, Postgres 1970-01-01T00:00:02.000Z 120");
    expect(firstDifference(node, [{ at: 0, offset: 60 }])).toBe("Node 1970-01-01T00:00:01.000Z 120, Postgres nothing");
  });
});
