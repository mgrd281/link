import { afterEach, describe, expect, it, vi } from "vitest";

const given = vi.hoisted(() => ({ options: undefined as { global?: { fetch?: typeof fetch } } | undefined }));
vi.mock("@supabase/ssr", () => ({
  createBrowserClient: (_url: string, _key: string, options: { global?: { fetch?: typeof fetch } }) => {
    given.options = options;
    return {};
  },
}));

describe("the browser's Supabase client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lets the log-out request outlive a page that loads itself anew, and sends every other request as it came", async () => {
    const sent = vi.fn<typeof fetch>(() => Promise.resolve(new Response()));
    vi.stubGlobal("window", { location: { protocol: "https:" } });
    vi.stubGlobal("fetch", sent);
    const { createBrowserSupabase } = await import("./browser-client");
    createBrowserSupabase();
    const own = given.options?.global?.fetch;
    expect(own).toBeDefined();
    await own?.("https://p.supabase.co/auth/v1/logout?scope=local", { method: "POST" });
    await own?.("https://p.supabase.co/auth/v1/token", { method: "POST" });
    expect(sent.mock.calls).toEqual([
      ["https://p.supabase.co/auth/v1/logout?scope=local", { method: "POST", keepalive: true }],
      ["https://p.supabase.co/auth/v1/token", { method: "POST" }],
    ]);
  });
});
