import { describe, expect, it } from "vitest";

import { csvCell, fansCsv, parseCounts, type Fan } from "./list";

describe("the fan list's CSV (ADR 0122)", () => {
  it("keeps a formula-looking cell as text and doubles quotes", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) {
      expect(csvCell(`${start}HYPERLINK("https://evil.example")`), JSON.stringify(start)).toBe(`"'${start}HYPERLINK(""https://evil.example"")"`);
    }
    expect(csvCell("lena@example.de")).toBe('"lena@example.de"');
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvCell("a,b\nc")).toBe('"a,b\nc"');
  });

  it("writes one row per fan: the address, when they confirmed and the sign-up block's name", () => {
    const fans: Fan[] = [
      { id: "1", email: "lena@example.de", confirmedAt: "2026-12-10T09:05:00.000Z", source: "news" },
      { id: "2", email: "-rafi@example.de", confirmedAt: "2026-12-09T18:00:00.000Z", source: "gone" },
    ];
    const csv = fansCsv(fans, { email: "E-Mail", confirmed: "Bestätigt", source: "Formular" }, (id) => (id === "news" ? "=Newsletter" : id));
    expect(csv.split("\n")).toEqual([
      '"E-Mail","Bestätigt","Formular"',
      '"lena@example.de","2026-12-10T09:05:00.000Z","\'=Newsletter"',
      '"\'-rafi@example.de","2026-12-09T18:00:00.000Z","gone"',
    ]);
  });

  it("reads my_fan_counts() defensively", () => {
    expect(parseCounts({ confirmed: 3, pending: 1, unsubscribed: 2 })).toEqual({ confirmed: 3, pending: 1, unsubscribed: 2 });
    expect(parseCounts({ confirmed: "3", pending: -1, unsubscribed: 2.7 })).toEqual({ confirmed: 0, pending: 0, unsubscribed: 2 });
    expect(parseCounts(null)).toEqual({ confirmed: 0, pending: 0, unsubscribed: 0 });
  });
});
