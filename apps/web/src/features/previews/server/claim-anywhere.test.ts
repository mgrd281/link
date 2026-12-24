import type { Page } from "@linkyo/blocks";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { emailHash } from "../private";

/** H3.4: who may take a prepared page over, asked of the code first and then of the database. */
interface State {
  enabled: boolean;
  own: { kind: string };
  rpc: ReturnType<typeof vi.fn<(name: string, args: unknown, signal: AbortSignal) => Promise<{ data: unknown; error: unknown }>>>;
}
const state = vi.hoisted((): State => ({
  enabled: true,
  own: { kind: "none" },
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.enabled;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({ rpc: (name: string, args: unknown) => ({ abortSignal: (signal: AbortSignal) => state.rpc(name, args, signal) }) }),
}));
vi.mock("../claim", async (original) => ({ ...(await original<object>()), findPrepared: () => state.own }));

const { claimInDatabase, findPreparedAnywhere } = await import("./claim-anywhere");

const input = { email: "Mira@Example.com ", username: "juna", invite: "juna-neu", locale: "en" };
const page = (locale: "de" | "en" | "ar"): Page => ({
  profile: { username: "old-name", displayName: locale, bio: "", avatar: { src: "sample:avatar-1", alt: "" }, verified: false, locale },
  blocks: [{ id: "l", type: "live", visible: true, highlight: false, title: "Live", url: "https://example.com", platform: "twitch", channel: "juna", isLive: true }],
});
const match = (over: Record<string, unknown> = {}) => ({ kind: "match", slug: "juna-neu", username: "juna", name: { de: "Juna" }, theme: { template: "nocturne" }, verified: true, pages: { de: page("de"), en: page("en") }, ...over });
const answer = (data: unknown, error: unknown = null) => state.rpc.mockResolvedValue({ data, error });

beforeEach(() => {
  state.enabled = true;
  state.own = { kind: "none" };
  state.rpc.mockReset().mockResolvedValue({ data: { kind: "none" }, error: null });
});

describe("findPreparedAnywhere", () => {
  it("lets the code's answer win, without asking", async () => {
    for (const kind of ["match", "reserved", "mismatch"]) {
      state.own = { kind };
      expect(await findPreparedAnywhere(input)).toEqual({ kind });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("stays with the code without real accounts", async () => {
    state.enabled = false;
    expect(await findPreparedAnywhere(input)).toEqual({ kind: "none" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("asks the database otherwise", async () => {
    answer({ kind: "reserved" });
    expect(await findPreparedAnywhere(input)).toEqual({ kind: "reserved" });
  });
});

describe("claimInDatabase", () => {
  it("sends a hash and never the address", async () => {
    await claimInDatabase(input);
    expect(state.rpc.mock.calls[0]?.slice(0, 2)).toEqual(["prepared_claim", { invite: "juna-neu", email_sha256: emailHash("mira@example.com"), wanted: "juna" }]);
    expect(JSON.stringify(state.rpc.mock.calls).toLowerCase()).not.toContain("mira@example.com");
    await claimInDatabase({ email: "", username: "juna", locale: "de" });
    expect(state.rpc.mock.calls[1]?.[1]).toMatchObject({ invite: "" });
  });

  it("answers none, reserved and mismatch as the database says, and none without the migration", async () => {
    for (const kind of ["none", "reserved", "mismatch"]) {
      answer({ kind });
      expect(await claimInDatabase(input)).toEqual({ kind });
    }
    answer(null, { code: "PGRST202", message: "Could not find the function public.prepared_claim" });
    expect(await claimInDatabase(input)).toEqual({ kind: "none" });
  });

  it("hands the page over in the asked language, with the page's address and badge", async () => {
    answer(match());
    const found = await claimInDatabase(input);
    expect(found).toMatchObject({ kind: "match", slug: "juna-neu", username: "juna", theme: { template: "nocturne" }, page: { profile: { username: "juna", displayName: "en", verified: true } } });
    // "Live now" is a moment, not content.
    expect(found.kind === "match" && found.page.blocks[0]).toMatchObject({ isLive: false });
    answer(match({ verified: false, pages: { en: { ...page("en"), profile: { ...page("en").profile, verified: true } } } }));
    expect(await claimInDatabase({ ...input, locale: "ar" })).toMatchObject({ page: { profile: { displayName: "en", verified: false } } });
  });

  it("takes the first language of de, en, ar when the asked one is missing", async () => {
    answer(match({ pages: { ar: page("ar"), en: page("en") } }));
    expect(await claimInDatabase({ ...input, locale: "de" })).toMatchObject({ page: { profile: { displayName: "en" } } });
  });

  it("is unanswered, never none, for an error, silence or a match nobody can read", async () => {
    for (const [data, error] of [
      [null, { code: "57014", message: "TimeoutError" }],
      [null, null],
      [{ kind: "maybe" }, null],
      [match({ pages: {} }), null],
      [match({ pages: { de: { profile: {} } } }), null],
      [match({ username: 7 }), null],
      [match({ slug: undefined }), null],
    ] as const) {
      answer(data, error);
      expect(await claimInDatabase(input), JSON.stringify(data)).toEqual({ kind: "unanswered" });
    }
    state.rpc.mockRejectedValue(new Error("network"));
    expect(await claimInDatabase(input)).toEqual({ kind: "unanswered" });
  });

  it("gives up when the caller's signal does", async () => {
    state.rpc.mockImplementation((_name, _args, signal) => Promise.resolve(signal.aborted ? { data: null, error: { message: "AbortError" } } : { data: { kind: "none" }, error: null }));
    expect(await claimInDatabase(input, AbortSignal.abort())).toEqual({ kind: "unanswered" });
  });
});
