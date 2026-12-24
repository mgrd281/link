import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Next remembers with every kept answer which tags its reads carried, so one word drops them all: a project's page and
 * card after the project was removed (nothing names it any more), an address asked for in capitals, a "not found". That
 * they are really gone is shown on a production build (e2e/share-cards-real.spec.ts).
 */
const asked = vi.fn<(url: string, init: RequestInit & { next?: { tags?: string[]; revalidate?: number } }) => Promise<Response>>();

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
  asked.mockReset();
  asked.mockImplementation(() => Promise.resolve(Response.json(null)));
  vi.stubGlobal("fetch", asked);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("what a public page is read with", () => {
  it.each([
    ["off", ["public_event_feeds", "public_page"]],
    ["on", ["public_page", "public_page_extras"]],
  ])("bookings %s: every read carries the page's tag, in lower case, and is not itself kept", async (bookings, reads) => {
    vi.stubEnv("NEXT_PUBLIC_BOOKINGS", bookings === "on" ? "1" : "");
    const { loadPublicPage } = await import("./public-page");
    expect(await loadPublicPage("Mila-Aurel")).toBeNull();
    expect(asked.mock.calls.map(([url]) => url.split("/").at(-1)).sort()).toEqual(reads);
    for (const [, init] of asked.mock.calls) {
      expect(init.next).toEqual({ tags: ["creator:mila-aurel"] });
      // The rest of the request is as the client makes it.
      expect(new Headers(init.headers).get("apikey")).toBe("sb_publishable_x");
      expect(init.method).toBe("POST");
    }
  });

  it("an address nobody can have gives no tag: a visitor writes it, and a tag has a length", async () => {
    const { creatorTag } = await import("./page-tag");
    expect(creatorTag(" MILA ")).toBe("creator:mila");
    for (const odd of ["", "a", "../admin", "x".repeat(300), "de/app"]) expect(creatorTag(odd), odd).toBeNull();
    const { loadPublicPage } = await import("./public-page");
    await loadPublicPage("x".repeat(300));
    for (const [, init] of asked.mock.calls) expect(init.next).toBeUndefined();
  });

  it("only this read has it: the other clients ask as before", async () => {
    const { anonServerSupabase } = await import("@/lib/supabase/server");
    await anonServerSupabase().rpc("username_status", { candidate: "mila" });
    expect(asked.mock.calls[0]?.[1].next).toBeUndefined();
  });
});
