import { describe, expect, it } from "vitest";

import { missingInDatabase } from "@/lib/supabase/missing";
import type { Db } from "@/lib/supabase/server";

import { ACCOUNT_DAILY_CALLS, INTERACTIVE_DAILY_CALLS, SYNC_DAILY_CALLS } from "../limits";

import { RpcFailed, takeCalls } from "./quota";

/** The quota shares (ADR 0104): the answer of event_feed_quota_take, and the share and account it is asked for. */

interface Call {
  name: string;
  args: Record<string, unknown>;
}

function fakeDb(answer: { data: unknown; error: { code?: string; message?: string } | null }) {
  const calls: Call[] = [];
  const db = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve(answer);
    },
  } as unknown as Db;
  return { db, calls };
}

const ACCOUNT = "0f4c5a3e-1111-4222-8333-444455556666";

describe("takeCalls", () => {
  it("maps the three answers", async () => {
    for (const answer of ["ok", "quota", "accountQuota"] as const) {
      const { db } = fakeDb({ data: answer, error: null });
      expect(await takeCalls(db, { wanted: 1, share: "interactive", cap: INTERACTIVE_DAILY_CALLS, account: ACCOUNT, accountCap: ACCOUNT_DAILY_CALLS })).toBe(answer);
    }
  });

  it("passes the share and the account with its cap", async () => {
    const { db, calls } = fakeDb({ data: "ok", error: null });
    await takeCalls(db, { wanted: 2, share: "interactive", cap: INTERACTIVE_DAILY_CALLS, account: ACCOUNT, accountCap: ACCOUNT_DAILY_CALLS });
    expect(calls).toEqual([{ name: "event_feed_quota_take", args: { wanted: 2, share: "interactive", cap: 500, account: ACCOUNT, account_cap: 100 } }]);
  });

  it("asks the job's share without an account", async () => {
    const { db, calls } = fakeDb({ data: "ok", error: null });
    await takeCalls(db, { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS });
    expect(calls).toEqual([{ name: "event_feed_quota_take", args: { wanted: 1, share: "sync", cap: 4000 } }]);
  });

  it("throws RpcFailed with the code when the database fails or answers something else", async () => {
    const missing = fakeDb({ data: null, error: { code: "PGRST202", message: "Could not find the function public.event_feed_quota_take" } });
    const thrown = await takeCalls(missing.db, { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS }).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(RpcFailed);
    expect(missingInDatabase(thrown as RpcFailed)).toBe(true);

    const invalid = fakeDb({ data: null, error: { code: "P0001", message: "linkyo:invalid" } });
    const refused = await takeCalls(invalid.db, { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS }).catch((error: unknown) => error);
    expect(refused).toMatchObject({ name: "RpcFailed", code: "P0001", message: "linkyo:invalid" });
    expect(missingInDatabase(refused as RpcFailed)).toBe(false);

    for (const data of ["maybe", null, true, 1]) {
      await expect(takeCalls(fakeDb({ data, error: null }).db, { wanted: 1, share: "sync", cap: SYNC_DAILY_CALLS })).rejects.toBeInstanceOf(RpcFailed);
    }
  });
});
