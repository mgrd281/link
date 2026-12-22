import { describe, expect, it } from "vitest";

import de from "@/messages/de.json";

import { sampleSystem } from "./sample";
import { judge, readSystem } from "./state";

/** The demo's System card: made up, but as the real route would answer, and never alarming by the hour of the day. */

const HOURS = Array.from({ length: 48 }, (_, half) => Date.parse("2026-12-24T00:00:00Z") + half * 30 * 60_000 + 7_000);

describe("sampleSystem", () => {
  it.each([true, false])("survives the reader (bookings %s)", (bookings) => {
    const sample = sampleSystem(HOURS[21] ?? 0, bookings);
    expect(readSystem(JSON.parse(JSON.stringify({ ok: true, ...sample })))).toEqual(sample);
  });

  it("is amber with one line while bookings are on: the e-mail that failed", () => {
    for (const now of HOURS) {
      const judged = judge(sampleSystem(now, true));
      expect(judged.problems, new Date(now).toISOString()).toEqual([{ id: "mailsFailed", level: "look", count: 1 }]);
      expect(judged.tiles).toEqual({ job: "ok", mails: "look", cron: "ok", errors: "ok" });
      expect([judged.cronFine, judged.cronAll]).toEqual([15, 15]);
    }
  });

  it("is green or grey without bookings, and shows nothing of them", () => {
    for (const now of HOURS) {
      const sample = sampleSystem(now, false);
      const judged = judge(sample);
      expect(judged.level).toBe("ok");
      expect(judged.tiles).toEqual({ job: "idle", mails: "idle", cron: "ok", errors: "ok" });
      expect(Object.values(judged.setup).every((part) => part.level === "ok" || part.level === "idle")).toBe(true);
      expect(judged.cron.map((job) => job.job).filter((job) => job.includes("booking"))).toEqual([]);
      if (sample.database === "missing") throw new Error("the demo has a database");
      expect([sample.database.heartbeats, sample.database.outbox, sample.database.calendars, sample.database.has.bookings]).toEqual([null, null, null, false]);
    }
  });

  it("runs the tasks that exist", () => {
    const { database } = sampleSystem(HOURS[0] ?? 0, true);
    if (database === "missing") throw new Error("the demo has a database");
    expect(database.cron?.map((job) => job.job)).toEqual(Object.keys(de.admin.overview.system.jobs).sort());
  });
});
