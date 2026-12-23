import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { adminStore } from "@/features/admin/store";

import { moderationTeam } from "./team";

/* The team's decisions on the made-up reports of the demo, which are loaded when somebody asks for one. */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: false }));

const REPORT = "5a3e1c00-0000-4000-8000-000000000001";
const decide = async () => {
  const { SAMPLES } = await import("./sample");
  const report = SAMPLES.map((sample) => sample.report(Date.now())).find((entry) => entry.id === REPORT);
  if (!report?.account) throw new Error("no sample report");
  const hide = { decision: "hide_block" as const, report, customer: report.account.id, reason: "Nennt eine Adresse.", ground: "illegal" as const, block: "about", actor: "elke@example.com" };
  return { hide, account: report.account };
};

describe("the demo's reports", () => {
  it("are one state for every action: decided once, lifted by its decision, and in the log", async () => {
    const record = vi.spyOn(adminStore, "record").mockReturnValue(true);
    const { hide, account } = await decide();
    // Two at once meet the same reports, although each waits for them to load.
    const both = await Promise.all([moderationTeam.decide(hide), moderationTeam.decide(hide)]);
    expect(both).toEqual([
      { ok: true, creatorMailed: false, reporterMailed: false },
      { ok: false, error: "alreadyDecided" },
    ]);
    expect(await moderationTeam.decide({ ...hide, report: null })).toEqual({ ok: false, error: "alreadyDone" });
    expect(await moderationTeam.lift({ customer: account.id, decision: "unknown", action: "hide_block", reason: "Erledigt.", actor: "elke@example.com", username: account.username })).toBe(false);
    expect(record.mock.calls).toEqual([["elke@example.com", "moderation.hide", "nora-keramik"]]);
  });

  it("never travel with the shell, which counts the queue on every page of the console", () => {
    expect(readFileSync(new URL("./team.ts", import.meta.url), "utf8")).not.toMatch(/from "\.\/sample"/);
  });
});
