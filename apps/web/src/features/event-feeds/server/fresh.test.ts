import { describe, expect, it } from "vitest";

import type { Db } from "@/lib/supabase/server";

import { readFresh } from "./fresh";

/**
 * The account's new shows (ADR 0104, "Follow-up: new shows"): what readFresh asks event_feed_seen for, as the account,
 * and that a missing table or any failure reads as nothing new.
 */

const ACCOUNT = "0f4c5a3e-1111-4222-8333-444455556666";
const NOW = new Date("2027-03-08T12:00:00.000Z");

function fakeDb(answer: { data: unknown; error: { code?: string; message?: string } | null } | Error) {
  const reads: string[] = [];
  const chain = {
    select: (columns: string) => {
      reads.push(`select ${columns}`);
      return chain;
    },
    eq: (column: string, value: unknown) => {
      reads.push(`eq ${column} ${String(value)}`);
      return chain;
    },
    gte: (column: string, value: unknown) => {
      reads.push(`gte ${column} ${String(value)}`);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  const db = {
    from: (table: string) => {
      reads.push(`from ${table}`);
      return chain;
    },
  } as unknown as Db;
  return { db, reads };
}

const row = (show_id: string, external_id = "K8vNf01") => ({ show_id, event_feeds: { provider: "ticketmaster", external_id } });

describe("readFresh", () => {
  it("reads the account's rows first seen after the connect in the last 7 days", async () => {
    const { db, reads } = fakeDb({ data: [row("a1"), row("b1", "K8vNf02")], error: null });
    expect(await readFresh(db, ACCOUNT, NOW)).toEqual(
      new Map([
        ["ticketmaster:K8vNf01", ["a1"]],
        ["ticketmaster:K8vNf02", ["b1"]],
      ]),
    );
    expect(reads).toEqual([
      "from event_feed_seen",
      "select show_id, event_feeds!inner(provider, external_id)",
      `eq event_feeds.profile_id ${ACCOUNT}`,
      "eq at_connect false",
      "gte first_seen_at 2027-03-01T12:00:00.000Z",
    ]);
  });

  it("reads a missing table, any other error and a thrown call as nothing new", async () => {
    for (const answer of [
      { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.event_feed_seen' in the schema cache" } },
      { data: null, error: { code: "42P01", message: 'relation "public.event_feed_seen" does not exist' } },
      { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } },
      new Error("fetch failed"),
      { data: "not rows", error: null },
    ]) {
      expect(await readFresh(fakeDb(answer).db, ACCOUNT, NOW)).toEqual(new Map());
    }
  });
});
