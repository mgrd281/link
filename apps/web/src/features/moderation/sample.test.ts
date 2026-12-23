import { afterEach, describe, expect, it, vi } from "vitest";

import { BOOKINGS_LABEL, BOOKINGS_TARGET, isBookingReport, MEDIA_KIT_TARGET, preselectedBlock, type TargetBlock } from "./types";

/** sample.ts reads the flag while it loads, as every build does: once with it and once without. */
async function samples(flag: string | undefined) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BOOKINGS", flag);
  return (await import("./sample")).SAMPLES;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const NOW = Date.parse("2026-12-23T12:00:00.000Z");

describe("the demo's reports (features/moderation/sample.ts)", () => {
  it("are four without bookings: nothing in them speaks of a booking", async () => {
    const list = await samples(undefined);
    expect(list).toHaveLength(4);
    expect(list.map((sample) => isBookingReport(sample.report(NOW).url))).toEqual([false, false, false, false]);
    expect(list.flatMap((sample) => sample.target?.blocks ?? []).some((block) => block.id === BOOKINGS_TARGET)).toBe(false);
    expect(JSON.stringify(list.map((sample) => [sample.report(NOW), sample.target]))).not.toMatch(/buch|termin/i);
  });

  it("are five with bookings: the last one came from a booking page, an hour ago", async () => {
    const list = await samples("1");
    expect(list).toHaveLength(5);
    const sample = list.at(-1);
    const report = sample?.report(NOW);
    expect(report).toMatchObject({
      page: "studio-ruhe",
      url: "https://linkyo.app/studio-ruhe/termin",
      category: "fraud",
      receivedAt: "2026-12-23T11:00:00.000Z",
      reporterEmail: "mia@example.com",
      state: "open",
      account: { id: "sample-ruhe", username: "studio-ruhe", status: "active", offline: false },
      decision: null,
    });
    expect(isBookingReport(report?.url ?? null)).toBe(true);
    expect(sample?.target).toMatchObject({ id: "sample-ruhe", username: "studio-ruhe", status: "active", inForce: [] });
  });

  it("list the creator's own block `bookings` first and the bookings themselves last, as the database does", async () => {
    const blocks = (await samples("1")).at(-1)?.target?.blocks;
    expect(blocks).toEqual([
      { id: "bookings", type: "text", label: "Buchungsablauf", visible: true, hidden: false },
      { id: BOOKINGS_TARGET, type: "bookings", label: BOOKINGS_LABEL, visible: true, hidden: false },
    ]);
  });

  it("carry their own ids, and only addresses that cannot reach anybody", async () => {
    const reports = (await samples("1")).map((sample) => sample.report(NOW));
    expect(new Set(reports.map((report) => report.id)).size).toBe(reports.length);
    for (const report of reports) expect(report.reporterEmail, report.page).toMatch(/@example\.com$/);
  });
});

describe("what \"Block ausblenden\" has chosen for a report (preselectedBlock)", () => {
  const own: TargetBlock = { id: "bookings", type: "text", label: "Buchungsablauf", visible: true, hidden: false };
  const row: TargetBlock = { id: BOOKINGS_TARGET, type: "bookings", label: BOOKINGS_LABEL, visible: true, hidden: false };
  const from = "https://linkyo.app/studio-ruhe/termin";

  it("is the bookings for a report from the booking page", () => {
    expect(preselectedBlock(from, [own, row])).toBe(BOOKINGS_TARGET);
    // The creator's own switch says nothing about it: hidden by the team is what counts.
    expect(preselectedBlock(from, [{ ...row, visible: false }])).toBe(BOOKINGS_TARGET);
  });

  it("is nothing when the bookings are hidden already, or the account has none", () => {
    expect(preselectedBlock(from, [own, { ...row, hidden: true }])).toBe("");
    expect(preselectedBlock(from, [own])).toBe("");
    expect(preselectedBlock(from, [])).toBe("");
  });

  it("is never the creator's own block `bookings`, nor the media kit", () => {
    expect(preselectedBlock(from, [own])).not.toBe("bookings");
    expect(preselectedBlock(from, [{ ...own, id: MEDIA_KIT_TARGET, type: "mediaKit" }])).toBe("");
  });

  it("is nothing for any other report", () => {
    for (const url of ["https://linkyo.app/studio-ruhe", "https://linkyo.app/studio-ruhe/termine", null]) expect(preselectedBlock(url, [own, row]), String(url)).toBe("");
  });
});
