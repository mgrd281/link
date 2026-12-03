import { describe, expect, it } from "vitest";

import { missingStats } from "@/features/analytics/answer";

import { missingInDatabase } from "./missing";

/** A database without a migration yet (build plan §1): recognised by code or by message, and nothing else. */
describe("missingInDatabase", () => {
  it("knows the four codes of a missing function or table", () => {
    expect(missingInDatabase({ code: "PGRST202", message: "Could not find the function public.event_feeds_claim(lease_seconds, max_feeds) in the schema cache" })).toBe(true);
    expect(missingInDatabase({ code: "PGRST205", message: "Could not find the table 'public.event_feeds' in the schema cache" })).toBe(true);
    expect(missingInDatabase({ code: "42883", message: "function public.event_feed_quota_take(integer, text, integer) does not exist" })).toBe(true);
    expect(missingInDatabase({ code: "42P01", message: 'relation "public.event_feeds" does not exist' })).toBe(true);
  });

  it("knows the messages when the code is lost", () => {
    expect(missingInDatabase({ message: "Could not find the function public.public_event_feeds in the schema cache" })).toBe(true);
    expect(missingInDatabase({ message: "Could not find the table 'public.event_feed_calls'" })).toBe(true);
    expect(missingInDatabase({ message: "function public.event_feeds_sweep() does not exist" })).toBe(true);
    expect(missingInDatabase({ message: 'relation "public.event_feeds" does not exist' })).toBe(true);
  });

  it("takes nothing else for a missing migration", () => {
    expect(missingInDatabase({ code: "P0001", message: "linkyo:tooMany" })).toBe(false);
    expect(missingInDatabase({ code: "42501", message: "permission denied for function event_feed_connect" })).toBe(false);
    expect(missingInDatabase({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(false);
    expect(missingInDatabase({ code: "", message: "TypeError: fetch failed" })).toBe(false);
    expect(missingInDatabase({})).toBe(false);
    expect(missingInDatabase(null)).toBe(false);
    expect(missingInDatabase(undefined)).toBe(false);
  });

  it("still answers as missingStats from its old import", () => {
    expect(missingStats).toBe(missingInDatabase);
    expect(missingStats({ code: "PGRST202", message: "Could not find the function public.my_page_stats" })).toBe(true);
    expect(missingStats({ code: "42501", message: "linkyo:forbidden" })).toBe(false);
  });
});
