import "server-only";

import type { Db } from "@/lib/supabase/server";

/**
 * Tour dates from ticket providers (ADR 0104): the provider's daily quota, held in SQL so it counts across every
 * server instance (event_feed_quota_take in 20261207100000_event_feeds.sql). Two shares per UTC day, so neither can
 * use up the other: `sync` (the job and the dashboard's refresh on open, SYNC_DAILY_CALLS) and `interactive` (lookups,
 * connects and "update now", INTERACTIVE_DAILY_CALLS). With an account, the calls also count towards that account's
 * day (ACCOUNT_DAILY_CALLS). Both or neither are taken; a refusal takes nothing.
 */

export type QuotaShare = "sync" | "interactive";
export type QuotaAnswer = "ok" | "quota" | "accountQuota";

/** A database call failed: its PostgREST or Postgres code and message (no request address, no key). */
export class RpcFailed extends Error {
  readonly code: string;

  constructor(error: { code?: string | undefined; message?: string | undefined }) {
    super(error.message ?? "database call failed");
    this.name = "RpcFailed";
    this.code = error.code ?? "";
  }
}

export interface TakeCalls {
  /** Provider calls about to be made (a connect makes two: the artist and its shows). */
  wanted: number;
  share: QuotaShare;
  /** The share's cap for the day. */
  cap: number;
  /** The account the calls are for (routes); the job passes none. */
  account?: string | undefined;
  accountCap?: number | undefined;
}

const ANSWERS: ReadonlySet<string> = new Set<QuotaAnswer>(["ok", "quota", "accountQuota"]);

/**
 * Takes `wanted` calls from today's share: "ok"; "quota" when the share is spent; "accountQuota" when the account's day
 * is spent. Throws RpcFailed when the database could not answer (missingInDatabase tells a missing migration) or
 * answered something else.
 */
export async function takeCalls(service: Db, { wanted, share, cap, account, accountCap }: TakeCalls): Promise<QuotaAnswer> {
  const { data, error } = await service.rpc("event_feed_quota_take", {
    wanted,
    share,
    cap,
    ...(account === undefined ? {} : { account }),
    ...(accountCap === undefined ? {} : { account_cap: accountCap }),
  });
  if (error) throw new RpcFailed(error);
  if (typeof data !== "string" || !ANSWERS.has(data)) throw new RpcFailed({ code: "unexpected", message: "event_feed_quota_take answered something else" });
  return data as QuotaAnswer;
}
