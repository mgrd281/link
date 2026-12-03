import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import type { Db } from "@/lib/supabase/server";

import { readRelease } from "./server";

/**
 * readRelease: how every server route reads an account's release (ADR 0098, spec §5.2). A flag set before the
 * migration reached the database must degrade to "no release", never fail the route that asks.
 */

const state = vi.hoisted(() => ({ flag: true }));

vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get manualPublishingEnabled() {
    return state.flag;
  },
}));

const OWNER = "0f4c5a3e-1111-4222-8333-444455556666";

type Answer = { data: unknown; error: { code: string; message: string } | null } | Error;

/** A client whose one read answers `answer`, recording what was asked. */
function fakeDb(answer: Answer) {
  const asked: string[] = [];
  const db = {
    from: (table: string) => {
      asked.push(`from ${table}`);
      const query = {
        select: (columns: string) => {
          asked.push(`select ${columns}`);
          return query;
        },
        eq: (column: string, value: string) => {
          asked.push(`eq ${column} ${value}`);
          return query;
        },
        maybeSingle: () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)),
      };
      return query;
    },
  };
  return { db: db as unknown as Db, asked };
}

const failure = (code: string, message = "error") => ({ data: null, error: { code, message } });

beforeEach(() => {
  state.flag = true;
});

describe("readRelease", () => {
  it("reads the account's row of site_releases on its own, never as an embed", async () => {
    const page = { profile: { displayName: "Mira" }, blocks: [] };
    const { db, asked } = fakeDb({ data: { page }, error: null });
    expect(await readRelease(db, OWNER)).toEqual({ state: "release", page });
    expect(asked).toEqual(["from site_releases", "select page", `eq profile_id ${OWNER}`]);
  });

  it("answers none when the account has no release (manual publishing is off for it)", async () => {
    expect(await readRelease(fakeDb({ data: null, error: null }).db, OWNER)).toEqual({ state: "none" });
  });

  it("answers none without asking the database while the build has no manual publishing", async () => {
    state.flag = false;
    const { db, asked } = fakeDb({ data: { page: {} }, error: null });
    expect(await readRelease(db, OWNER)).toEqual({ state: "none" });
    expect(asked).toEqual([]);
  });

  it("answers none on a database without the table or relationship (PGRST200, PGRST205, 42P01): the flag came first", async () => {
    for (const code of ["PGRST200", "PGRST205", "42P01"]) {
      expect(await readRelease(fakeDb(failure(code, "Could not find the table 'public.site_releases' in the schema cache")).db, OWNER), code).toEqual({ state: "none" });
    }
  });

  it("answers unknown on any other error, and never throws", async () => {
    for (const answer of [failure("", "TypeError: fetch failed"), failure("42501", "permission denied"), failure("PGRST116"), failure("08006")]) {
      expect(await readRelease(fakeDb(answer).db, OWNER), answer.error.code).toEqual({ state: "unknown" });
    }
    await expect(readRelease(fakeDb(new Error("socket hang up")).db, OWNER)).resolves.toEqual({ state: "unknown" });
  });
});
