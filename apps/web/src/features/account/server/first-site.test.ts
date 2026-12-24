import type { User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** H3.4: the first page of an invited person is never empty because the database could not be asked. */
interface State {
  claim: Record<string, unknown>;
  moved: boolean;
  copies: { folder: string; from: boolean[] }[];
  written: { table: string; row: unknown }[];
  existing: boolean;
  insertError: { message: string; code?: string } | null;
  /** The table whose read does not answer. */
  down: string | null;
}
const state = vi.hoisted((): State => ({
  claim: { kind: "none" },
  moved: true,
  copies: [],
  written: [],
  existing: false,
  insertError: null,
  down: null,
}));
vi.mock("@/features/previews/server/claim-anywhere", () => ({ findPreparedAnywhere: () => Promise.resolve(state.claim) }));
vi.mock("@/features/previews/server/pictures", () => ({
  movePicturesOnServer: (pages: object, folder: string, from: (path: string) => boolean) => {
    state.copies.push({ folder, from: [from("prepared/juna/2026/a.jpg"), from("someone/2026/a.jpg")] });
    const { de } = pages as { de: { profile: object } };
    return Promise.resolve(state.moved ? { de: { ...de, profile: { ...de.profile, bio: "moved" } } } : null);
  },
}));

const { ensureFirstSite } = await import("./first-site");

const user = { id: "u1", email: "mira@example.com", user_metadata: {} } as unknown as User;
const page = { profile: { username: "juna", displayName: "Juna", bio: "", avatar: { src: "", alt: "" }, verified: true, locale: "de" }, blocks: [] };
const service = {
  from: (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(state.down === table ? { data: null, error: { message: "fetch failed" } } : { data: table === "sites" ? (state.existing ? { profile_id: "u1" } : null) : { username: "juna", locale: "de" }, error: null }) }) }),
    insert: (row: unknown) => {
      state.written.push({ table, row });
      return Promise.resolve({ error: state.insertError });
    },
    update: (row: unknown) => ({
      eq: () => {
        state.written.push({ table, row });
        return Promise.resolve({ error: null });
      },
    }),
  }),
} as never;

beforeEach(() => {
  state.claim = { kind: "none" };
  state.moved = true;
  state.copies = [];
  state.written = [];
  state.existing = false;
  state.insertError = null;
  state.down = null;
});

describe("ensureFirstSite", () => {
  it("writes nothing and says so when nobody could say whether a page waits", async () => {
    state.claim = { kind: "unanswered" };
    expect(await ensureFirstSite(service, user)).toBe(false);
    expect(state.written).toEqual([]);
  });

  it("writes nothing and says so when the page's pictures could not be copied", async () => {
    state.claim = { kind: "match", slug: "juna", username: "juna", theme: {}, page };
    state.moved = false;
    expect(await ensureFirstSite(service, user)).toBe(false);
    expect(state.written).toEqual([]);
  });

  it("copies a prepared page's pictures into the account's own folder, then writes the page and the badge", async () => {
    state.claim = { kind: "match", slug: "juna", username: "juna", theme: {}, page };
    expect(await ensureFirstSite(service, user)).toBe(true);
    expect(state.copies).toEqual([{ folder: `u1/${new Date().getUTCFullYear()}/`, from: [true, false] }]);
    expect(state.written.map((write) => write.table)).toEqual(["sites", "profiles"]);
    expect(JSON.stringify(state.written[0]?.row)).toContain('"bio":"moved"');
  });

  it("is true for a starter page, an account that has one, and a failed insert (logged)", async () => {
    expect(await ensureFirstSite(service, user)).toBe(true);
    expect(state.copies).toEqual([]);
    state.existing = true;
    state.claim = { kind: "unanswered" };
    expect(await ensureFirstSite(service, user)).toBe(true);
    state.existing = false;
    state.claim = { kind: "none" };
    state.insertError = { message: "boom" };
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await ensureFirstSite(service, user)).toBe(true);
    expect(log).toHaveBeenCalledWith("first site failed", "boom");
    log.mockRestore();
  });

  it.each(["sites", "profiles"])("writes nothing and says so when %s could not be read", async (table) => {
    state.down = table;
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await ensureFirstSite(service, user)).toBe(false);
    expect(log).toHaveBeenCalledWith("first site: read failed", "fetch failed");
    expect(state.written).toEqual([]);
    log.mockRestore();
  });

  it("says so when the prepared page could not be written, and gives no badge; one written a moment ago is fine", async () => {
    state.claim = { kind: "match", slug: "juna", username: "juna", theme: {}, page };
    state.insertError = { message: "boom" };
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await ensureFirstSite(service, user)).toBe(false);
    expect(state.written.map((write) => write.table)).toEqual(["sites"]);
    // The code typed and the link pressed at the same moment: the other one has written the page.
    state.insertError = { message: "duplicate key value", code: "23505" };
    expect(await ensureFirstSite(service, user)).toBe(true);
    log.mockRestore();
  });
});
