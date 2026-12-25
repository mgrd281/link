"use client";

import { EVENT_FEED_ID, EVENT_FEED_NAME_MAX, EVENT_FEED_PROVIDERS, type EventFeedProvider } from "@linkyo/blocks/rules";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { STORAGE_KEY, type DemoFeed } from "@/features/account/local-store";
import { accountStore } from "@/features/account/store";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";

/*
 * Tour dates on a customer's Overview (ADR 0104, the follow-up "a line in the team console's customer screen"): which
 * artists the account connected and whether each is read. Support answers "my dates are missing" from it.
 * - Real accounts: public.event_feeds under row-level security ("team reads event feeds", customers.view) and the
 *   column grant; only the name, provider and state, never the shows or the job's bookkeeping. A database without the
 *   table answers `off` and the line is left out.
 * - Demo: the accounts in this browser (`db.eventFeeds`); a sample customer has none.
 */

/** One connected artist as the team sees it. */
export interface TeamFeed {
  provider: EventFeedProvider;
  id: string;
  name: string;
  /** "error" after three failed reads in a row; "gone" when the provider no longer knows the artist. */
  status: "ok" | "error" | "gone";
}

export type TourDates =
  | { status: "loading" }
  /** The database has no tour dates yet: say nothing. */
  | { status: "off" }
  /** They could not be read: a dash, never "none". */
  | { status: "error" }
  | { status: "ready"; feeds: TeamFeed[] };

/** The columns read: each in the migration's grant to `authenticated` (tour-dates.test.ts checks them). */
export const TEAM_FEED_COLUMNS = "provider, external_id, name, status";

const FEED_STATUSES = ["ok", "error", "gone"] as const;

/**
 * Table rows as artists: a row that does not parse (unknown provider, a bad id, no name) is left out. Checked by hand,
 * by the rules of event-feeds/rows.ts, whose schema would bring Zod into the customer screen's first load (ADR 0137);
 * tour-dates.test.ts compares the two.
 */
export function teamFeeds(rows: unknown): TeamFeed[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: unknown) => {
    if (typeof row !== "object" || row === null) return [];
    const { provider: from, external_id: id, name: given, status: state } = row as Record<string, unknown>;
    const provider = EVENT_FEED_PROVIDERS.find((known) => known === from);
    const status = FEED_STATUSES.find((known) => known === state);
    const name = typeof given === "string" ? given.trim() : "";
    if (!provider || !status || typeof id !== "string" || !EVENT_FEED_ID.test(id) || name === "" || name.length > EVENT_FEED_NAME_MAX) return [];
    return [{ provider, id, name, status }];
  });
}

/** What a read of the table answered, as the line's state. */
export function tourDatesFrom(answer: { data: unknown; error: { code?: string; message?: string } | null }): TourDates {
  if (answer.error) return missingInDatabase(answer.error) ? { status: "off" } : { status: "error" };
  return { status: "ready", feeds: teamFeeds(answer.data) };
}

function useLiveTourDates(customerId: string, enabled: boolean): TourDates {
  const [state, setState] = useState<{ key: string; value: TourDates }>({ key: "", value: { status: "loading" } });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    browserSupabase()
      .from("event_feeds")
      .select(TEAM_FEED_COLUMNS)
      .eq("profile_id", customerId)
      .order("created_at", { ascending: true })
      .then(
        (answer) => {
          if (live) setState({ key: customerId, value: tourDatesFrom(answer) });
        },
        () => {
          if (live) setState({ key: customerId, value: { status: "error" } });
        },
      );
    return () => {
      live = false;
    };
  }, [customerId, enabled]);
  if (!enabled) return { status: "off" };
  return state.key === customerId ? state.value : { status: "loading" };
}

/**
 * One demo account's connected artists, in the order they were connected, from the demo store's JSON (`raw`), without
 * signing anyone in. Here rather than in local-store.ts, which the dashboard loads first. None for an unknown account
 * or anything that does not parse; an entry without a name or time is left out (storage anyone can edit).
 */
export function deviceEventFeeds(raw: string | null, accountId: string): DemoFeed[] {
  let feeds: unknown;
  try {
    const db = JSON.parse(raw ?? "null") as { version?: unknown; eventFeeds?: Record<string, unknown> } | null;
    feeds = db?.version === 1 ? db.eventFeeds?.[accountId] : undefined;
  } catch {
    return [];
  }
  if (!Array.isArray(feeds)) return [];
  const valid = (feed: unknown): feed is DemoFeed =>
    typeof feed === "object" && feed !== null && typeof (feed as DemoFeed).name === "string" && typeof (feed as DemoFeed).connectedAt === "string";
  return feeds.filter(valid).sort((a, b) => a.connectedAt.localeCompare(b.connectedAt));
}

/** The accounts created in this browser, read whenever they change (this tab or another). */
const readRaw = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
};

function useDemoTourDates(customerId: string, enabled: boolean): TourDates {
  const raw = useSyncExternalStore((listener) => accountStore.subscribe(listener), readRaw, () => "");
  return useMemo(() => {
    if (!enabled) return { status: "off" };
    const feeds = deviceEventFeeds(raw, customerId);
    // The demo keeps only the connection; its fictional provider always answers.
    return { status: "ready", feeds: feeds.map(({ provider, id, name }) => ({ provider, id, name, status: "ok" as const })) };
  }, [raw, customerId, enabled]);
}

/**
 * The artists one customer connected. `enabled` false (a role without customers.view): nothing is asked, `off`.
 */
export const useCustomerTourDates: (customerId: string, enabled: boolean) => TourDates = supabaseEnabled
  ? useLiveTourDates
  : useDemoTourDates;
