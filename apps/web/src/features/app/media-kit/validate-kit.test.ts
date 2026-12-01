import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { contactEmailError, emptyReachDraft, reachDraft, reachFromDraft, updatedCount, validateReach, withAt, type ReachDraft } from "./validate-kit";

const draft = (patch: Partial<ReachDraft>): ReachDraft => ({ ...emptyReachDraft("acct-1"), handle: "@mila", url: "https://www.instagram.com/mila/", ...patch });

describe("the reach sheet's checks (ADR 0095)", () => {
  it("starts empty with the platform's own metric, and fills nothing in", () => {
    expect(emptyReachDraft("a", "youtube")).toMatchObject({ platform: "youtube", metric: "subscribers", value: "", extra: "", handle: "", url: "" });
    expect(emptyReachDraft("a", "spotify").metric).toBe("listeners");
  });

  it("stores a count typed as 83.1K as 83100, and a handle with its @", () => {
    const { account, errors } = reachFromDraft(draft({ handle: "mila", value: "83.1K" }));
    expect(errors).toBeNull();
    expect(account).toEqual({ id: "acct-1", platform: "instagram", handle: "@mila", url: "https://www.instagram.com/mila/", metric: "followers", value: 83_100 });
  });

  it("refuses a number it would have to guess, in its own words", () => {
    expect(validateReach(draft({ value: "83.1" }))).toEqual({ value: "mediaKit.count" });
    expect(validateReach(draft({ value: "lots" }))).toEqual({ value: "mediaKit.count" });
    expect(validateReach(draft({ value: "1K", extra: "2,5" }))).toEqual({ "extra.value": "mediaKit.count" });
  });

  it("asks for the profile address once a number is given: every number links to where it can be checked", () => {
    expect(validateReach(draft({ url: "", value: "83117" }))).toEqual({ url: "mediaKit.urlForNumber" });
    // Without a number the account is the creator's to fill (shown only to them): no address needed yet.
    expect(validateReach(draft({ url: "", value: "" }))).toBeNull();
    expect(validateReach(draft({ url: "mailto:mila@example.com", value: "1" }))).toEqual({ url: "url" });
    expect(validateReach(draft({ url: "javascript:alert(1)" }))).toEqual({ url: "url" });
  });

  it("reads the schema's own problems in the dashboard's words", () => {
    expect(validateReach(draft({ handle: "" }))).toEqual({ handle: "required" });
    expect(validateReach(draft({ handle: `@${"a".repeat(40)}` }))).toEqual({ handle: "tooLong" });
    expect(validateReach(draft({ group: "B".repeat(33) }))).toEqual({ group: "tooLong" });
    expect(validateReach(draft({ note: "n".repeat(33) }))).toEqual({ note: "tooLong" });
    expect(validateReach(draft({ value: "10000000001" }))).toEqual({ value: "mediaKit.count" });
  });

  it("keeps a second number and its kind, a group and a note, trimmed", () => {
    const { account } = reachFromDraft(draft({ platform: "tiktok", metric: "followers", value: "83117", extraMetric: "likes", extra: "2.5M", group: "  BUCHAN ", note: " Main account " }));
    expect(account).toMatchObject({ handle: "@mila", value: 83_117, extra: { metric: "likes", value: 2_500_000 }, group: "BUCHAN", note: "Main account" });
  });

  it("edits a saved account as digits, never as a rounded figure", () => {
    const saved = { id: "tt", platform: "tiktok" as const, handle: "@elijah_buchan", url: "https://www.tiktok.com/@elijah_buchan", metric: "followers" as const, value: 83_117, extra: { metric: "likes" as const, value: 2_500_000 } };
    expect(reachDraft(saved)).toMatchObject({ value: "83117", extra: "2500000", extraMetric: "likes", group: "", note: "" });
    expect(reachFromDraft(reachDraft(saved)).account).toEqual(saved);
  });

  it("adds an @ only where the platform writes one", () => {
    expect(withAt("instagram", "mila")).toBe("@mila");
    expect(withAt("threads", "@mila")).toBe("@mila");
    expect(withAt("twitch", "mila")).toBe("mila");
    expect(withAt("youtube", "  ")).toBe("");
  });
});

describe("Update numbers (ADR 0095)", () => {
  const withUrl = { url: "https://www.instagram.com/mila/" };
  it("reads each number, leaves an empty field empty, and asks for the address first", () => {
    expect(updatedCount("83,1 Tsd.", withUrl)).toEqual({ value: 83_100 });
    expect(updatedCount(" ", withUrl)).toEqual({ value: undefined });
    expect(updatedCount("83.1", withUrl)).toEqual({ error: "mediaKit.count" });
    expect(updatedCount("83117", {})).toEqual({ error: "mediaKit.urlForNumber" });
  });
});

describe("the business e-mail", () => {
  it("is fine empty (the page's own is used) or well formed", () => {
    expect(contactEmailError("")).toBeNull();
    expect(contactEmailError(" mila@example.com ")).toBeNull();
    expect(contactEmailError("mila@")).toBe("invalidEmail");
    expect(contactEmailError("mila@example.com?bcc=x@y.z")).toBe("invalidEmail");
  });
});

describe("the errors' words", () => {
  it("exist in every language for every key the checks give", () => {
    for (const messages of [de, en, ar]) {
      for (const key of ["count", "urlForNumber", "needsEmail", "needsReach"] as const) expect(messages.app.mediaKit.errors[key].length, key).toBeGreaterThan(0);
      for (const key of ["required", "tooLong", "url", "invalidEmail"] as const) expect(messages.app.errors[key].length, key).toBeGreaterThan(0);
    }
  });
});
