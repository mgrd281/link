import { beforeEach, describe, expect, it, vi } from "vitest";

import { FAN_ROUTE_LIMITS } from "@/features/fans/limits";

/**
 * POST /api/fans/subscribe (ADR 0122): the plain form gets a 303 to the result page, the island's JSON a state; another
 * site's post is refused; the first layer of limits (ADR 0090) counts per client address, per page and per e-mail
 * address, never the machine itself; a sample form is never counted and never stored. The database and the mail are
 * stubbed.
 */
const world = vi.hoisted(() => ({ rpc: [] as unknown[], mails: 0, enabled: true }));
vi.mock("@/features/fans/server/config", () => ({ fanListEnabled: () => world.enabled }));
vi.mock("@/features/creator/public-page", () => ({
  loadPublicPage: (handle: string) =>
    Promise.resolve(
      handle === "mila"
        ? {
            page: {
              profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
              blocks: [{ id: "news", type: "newsletter", title: "News", visible: true, highlight: false }],
            },
            paused: false,
          }
        : null,
    ),
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (_name: string, args: unknown) => {
      world.rpc.push(args);
      return Promise.resolve({ data: { state: "mail", name: "Mila" }, error: null });
    },
  }),
}));
vi.mock("@/features/admin/mail", () => ({
  deliver: async (message: () => Promise<unknown>) => {
    if (await message()) world.mails += 1;
    return true;
  },
}));

const { POST } = await import("./route");

let n = 0;
/** A fresh address per call unless one is given (the limits are per address, page and e-mail). */
const freshEmail = () => `fan${String((n += 1))}@example.de`;

const formPost = (fields: Record<string, string>, from: string | null = "203.0.113.10", headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/fans/subscribe", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(from === null ? {} : { "x-forwarded-for": from }), ...headers },
    body: new URLSearchParams(fields).toString(),
  });

const jsonPost = (body: Record<string, string>, from: string | null = "203.0.113.10") =>
  new Request("http://localhost/api/fans/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json", ...(from === null ? {} : { "x-forwarded-for": from }) },
    body: JSON.stringify(body),
  });

const signUp = (extra: Record<string, string> = {}) => ({ page: "mila", block: "news", email: freshEmail(), locale: "de", back: "/mila", ...extra });

describe("POST /api/fans/subscribe", () => {
  beforeEach(() => {
    world.rpc = [];
    world.mails = 0;
    world.enabled = true;
  });

  it("answers the plain form with a 303 to the result page, and the island's JSON with its state", async () => {
    const form = await POST(formPost(signUp(), "203.0.113.1"));
    expect(form.status).toBe(303);
    expect(form.headers.get("location")).toBe("/de/fans/sent?state=sent&back=%2Fmila");
    expect(form.headers.get("set-cookie")).toBeNull();
    const json = await POST(jsonPost(signUp(), "203.0.113.2"));
    expect(json.status).toBe(200);
    await expect(json.json()).resolves.toEqual({ state: "sent" });
    expect(world.rpc).toHaveLength(2);
    expect(world.mails).toBe(2);
  });

  it("drops a way back that is not a page of this site", async () => {
    const response = await POST(formPost(signUp({ back: "https://evil.example/" }), "203.0.113.3"));
    expect(response.headers.get("location")).toBe("/de/fans/sent?state=sent");
  });

  it("refuses another site's post", async () => {
    const response = await POST(formPost(signUp(), "203.0.113.4", { "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
    expect(world.rpc).toEqual([]);
  });

  it("answers a sample form without counting or storing anything", async () => {
    for (let i = 0; i < FAN_ROUTE_LIMITS.email + 2; i += 1) {
      const response = await POST(formPost({ sample: "1", locale: "ar", back: "/ar/p/nizar" }, null));
      expect(response.headers.get("location")).toBe("/ar/fans/sent?state=sample&back=%2Far%2Fp%2Fnizar");
    }
    expect(world.rpc).toEqual([]);
    expect(world.mails).toBe(0);
  });

  it("says 'unavailable' while the list is off, and stores nothing", async () => {
    world.enabled = false;
    const response = await POST(jsonPost(signUp(), "203.0.113.5"));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ state: "unavailable" });
    expect(world.rpc).toEqual([]);
  });

  it("refuses a body larger than a sign-up as an invalid one", async () => {
    const response = await POST(jsonPost(signUp({ email: `${"a".repeat(3000)}@example.de` }), "203.0.113.6"));
    expect(response.status).toBe(400);
    expect(world.rpc).toEqual([]);
  });

  it("limits sign-ups per client address, with Retry-After, while another address and the machine itself go on", async () => {
    for (let i = 0; i < FAN_ROUTE_LIMITS.address; i += 1) expect((await POST(jsonPost(signUp(), "198.51.100.7"))).status).toBe(200);
    const refused = await POST(jsonPost(signUp(), "198.51.100.7"));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    await expect(refused.json()).resolves.toEqual({ state: "limited" });
    const form = await POST(formPost(signUp(), "198.51.100.7"));
    expect(form.headers.get("location")).toBe("/de/fans/sent?state=limited&back=%2Fmila");
    expect((await POST(jsonPost(signUp(), "198.51.100.8"))).status).toBe(200);
    expect((await POST(jsonPost(signUp(), "127.0.0.1"))).status).toBe(200);
  });

  it("limits sign-ups of one e-mail address from many places", async () => {
    const email = "same@example.de";
    for (let i = 0; i < FAN_ROUTE_LIMITS.email; i += 1) expect((await POST(jsonPost(signUp({ email }), `192.0.2.${String(i + 1)}`))).status).toBe(200);
    const refused = await POST(jsonPost(signUp({ email: " SAME@example.de " }), "192.0.2.200"));
    expect(refused.status).toBe(429);
  });
});
