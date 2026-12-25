import { afterEach, describe, expect, it, vi } from "vitest";

import type { Db } from "@/lib/supabase/server";

import { releaseDomain, verifiedDomainOf } from "./release";

/** A client whose custom_domains read answers `row` (or throws), recording the account it was scoped to. */
function dbWith(row: { hostname: string; verified_at: string | null } | null, fail = false) {
  const scoped: unknown[] = [];
  const db = {
    from: (table: string) => {
      expect(table).toBe("custom_domains");
      return {
        select: () => ({
          eq: (_column: string, account: unknown) => {
            scoped.push(account);
            return { maybeSingle: () => (fail ? Promise.reject(new Error("down")) : Promise.resolve({ data: row, error: null })) };
          },
        }),
      };
    },
  } as unknown as Db;
  return { db, scoped };
}

const on = () => {
  vi.stubEnv("VERCEL_API_TOKEN", "vercel-local-test");
  vi.stubEnv("VERCEL_PROJECT_ID", "prj_local");
  vi.stubEnv("VERCEL_API_BASE", "http://127.0.0.1:54395");
  vi.stubEnv("VERCEL", undefined);
};

describe("releasing an account's domain when the account goes (ADR 0125)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads nothing while the feature is off, and sends nothing", async () => {
    vi.stubEnv("VERCEL_API_TOKEN", undefined);
    const { db, scoped } = dbWith({ hostname: "mila.example.test", verified_at: "2026-12-01T09:00:00Z" });
    expect(await verifiedDomainOf(db, "acct")).toBeNull();
    expect(scoped).toEqual([]);
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    await releaseDomain("mila.example.test");
    expect(send).not.toHaveBeenCalled();
  });

  it("names a verified domain of that account only; a pending one never reached Vercel", async () => {
    on();
    const verified = dbWith({ hostname: "mila.example.test", verified_at: "2026-12-01T09:00:00Z" });
    expect(await verifiedDomainOf(verified.db, "acct")).toBe("mila.example.test");
    expect(verified.scoped).toEqual(["acct"]);
    expect(await verifiedDomainOf(() => dbWith({ hostname: "mila.example.test", verified_at: null }).db, "acct")).toBeNull();
    expect(await verifiedDomainOf(dbWith(null).db, "acct")).toBeNull();
    expect(await verifiedDomainOf(dbWith(null, true).db, "acct")).toBeNull();
    // The team's deletion without a service key: no domain, and the deletion goes on.
    expect(
      await verifiedDomainOf(() => {
        throw new Error("SUPABASE_SECRET_KEY is not set");
      }, "acct"),
    ).toBeNull();
  });

  it("removes the domain from the Vercel project, and only logs a failure, without the hostname", async () => {
    on();
    const send = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", send);
    await releaseDomain("mila.example.test");
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:54395/v9/projects/prj_local/domains/mila.example.test");
    expect(init.method).toBe("DELETE");

    await releaseDomain(null);
    expect(send).toHaveBeenCalledTimes(1);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    await expect(releaseDomain("mila.example.test")).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("custom_domain_release_failed");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("mila");
  });
});
