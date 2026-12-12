import { beforeEach, describe, expect, it, vi } from "vitest";

import { FAN_ROUTE_LIMITS } from "@/features/fans/limits";
import { MINUTE, rateLimit } from "@/lib/rate-limit";

/**
 * The buttons on a fan e-mail's two pages (ADR 0122): POST /api/fans/confirm and /api/fans/unsubscribe act on the link
 * and lead back to its page. Too many tries from one place never end in an empty body: the answer is the same calm
 * page, in the language the form asked for, saying how many minutes to wait, and nothing is done. The database is
 * stubbed (`actOnLink`).
 */
const world = vi.hoisted((): { acted: [string, unknown][]; locale: string | null } => ({ acted: [], locale: "en" }));
vi.mock("@/features/fans/server/links", () => ({
  actOnLink: (kind: string, token: unknown) => {
    world.acted.push([kind, token]);
    return Promise.resolve({ done: world.locale !== null, locale: world.locale });
  },
}));

const { linkButton, linkPagePath, pageWait, waitMinutes } = await import("./link-button");

const TOKEN = "A".repeat(43);

const post = (fields: Record<string, string>, from = "203.0.113.20", headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/fans/confirm", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": from, ...headers },
    body: new URLSearchParams(fields).toString(),
  });

beforeEach(() => {
  world.acted = [];
  world.locale = "en";
});

describe("linkButton", () => {
  it("acts on the link and leads back to its page in the language of the address's row", async () => {
    const POST = linkButton("confirm", rateLimit({ name: "t-confirm", max: 5, windowMs: 60 * MINUTE }));
    const response = await POST(post({ t: TOKEN, locale: "de" }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/en/fans/confirm?t=${TOKEN}`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(world.acted).toEqual([["confirm", TOKEN]]);
  });

  it("falls back to the form's language for an unknown link, and to German for none", async () => {
    world.locale = null;
    const POST = linkButton("unsubscribe", rateLimit({ name: "t-unknown", max: 5, windowMs: 60 * MINUTE }));
    expect((await POST(post({ t: "nope", locale: "ar" }))).headers.get("location")).toBe("/ar/fans/unsubscribe?t=nope");
    expect((await POST(post({ t: TOKEN, locale: "xx" }))).headers.get("location")).toBe(`/de/fans/unsubscribe?t=${TOKEN}`);
    expect((await POST(post({ locale: "en" }))).headers.get("location")).toBe("/en/fans/unsubscribe");
  });

  it("refuses another site's post and does nothing", async () => {
    const POST = linkButton("confirm", rateLimit({ name: "t-cross", max: 5, windowMs: 60 * MINUTE }));
    const response = await POST(post({ t: TOKEN, locale: "de" }, "203.0.113.21", { "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
    expect(world.acted).toEqual([]);
  });

  it("answers too many tries with the calm page and the minutes to wait, not an empty 429, and does nothing", async () => {
    const POST = linkButton("unsubscribe", rateLimit({ name: "t-limited", max: 1, windowMs: 60 * MINUTE }));
    await POST(post({ t: TOKEN, locale: "ar" }, "203.0.113.22"));
    world.acted = [];
    const limited = await POST(post({ t: TOKEN, locale: "ar" }, "203.0.113.22"));
    expect(limited.status).toBe(303);
    // The window is an hour and has just begun: the page says 60 minutes, in the form's language, with the button's token.
    expect(limited.headers.get("location")).toBe(`/ar/fans/unsubscribe?t=${TOKEN}&wait=60`);
    expect(limited.headers.get("cache-control")).toBe("no-store");
    expect(world.acted).toEqual([]);
    // Another place is not held back.
    expect((await POST(post({ t: TOKEN, locale: "ar" }, "203.0.113.23"))).headers.get("location")).toBe(`/en/fans/unsubscribe?t=${TOKEN}`);
  });

  it("never counts the machine itself (loopback)", async () => {
    const POST = linkButton("confirm", rateLimit({ name: "t-loopback", max: 1, windowMs: 60 * MINUTE }));
    for (let i = 0; i < 3; i += 1) {
      expect((await POST(post({ t: TOKEN, locale: "de" }, "127.0.0.1"))).headers.get("location")).toBe(`/en/fans/confirm?t=${TOKEN}`);
    }
  });
});

describe("the routes", () => {
  it("POST /api/fans/confirm leads back to the page with a wait after FAN_ROUTE_LIMITS.links tries from one place", async () => {
    const { POST } = await import("@/app/api/fans/confirm/route");
    for (let i = 0; i < FAN_ROUTE_LIMITS.links; i += 1) {
      expect((await POST(post({ t: TOKEN, locale: "de" }, "198.51.100.30"))).headers.get("location")).not.toContain("wait=");
    }
    const limited = await POST(post({ t: TOKEN, locale: "de" }, "198.51.100.30"));
    expect(limited.status).toBe(303);
    expect(limited.headers.get("location")).toMatch(new RegExp(`^/de/fans/confirm\\?t=${TOKEN}&wait=\\d+$`));
  });

  it("POST /api/fans/unsubscribe does the same, never an empty body", async () => {
    const { POST } = await import("@/app/api/fans/unsubscribe/route");
    for (let i = 0; i < FAN_ROUTE_LIMITS.links; i += 1) await POST(post({ t: TOKEN, locale: "en" }, "198.51.100.31"));
    const limited = await POST(post({ t: TOKEN, locale: "en" }, "198.51.100.31"));
    expect(limited.status).toBe(303);
    expect(limited.headers.get("location")).toMatch(/^\/en\/fans\/unsubscribe\?t=A{43}&wait=\d+$/);
  });
});

describe("the wait", () => {
  it("is whole minutes, at least one, at most the hour's window", () => {
    expect(waitMinutes(1)).toBe(1);
    expect(waitMinutes(60)).toBe(1);
    expect(waitMinutes(61)).toBe(2);
    expect(waitMinutes(3600)).toBe(60);
    expect(waitMinutes(99_999)).toBe(60);
  });

  it("is read back by the page only as such a number", () => {
    expect(pageWait("1")).toBe(1);
    expect(pageWait("60")).toBe(60);
    for (const value of ["0", "61", "-1", "1.5", "abc", "", "999", undefined, ["5"]]) expect(pageWait(value), String(value)).toBeNull();
  });

  it("puts the token and the wait into the page's address, and nothing else", () => {
    expect(linkPagePath("confirm", "de", TOKEN)).toBe(`/de/fans/confirm?t=${TOKEN}`);
    expect(linkPagePath("unsubscribe", "ar", TOKEN, 7)).toBe(`/ar/fans/unsubscribe?t=${TOKEN}&wait=7`);
    expect(linkPagePath("confirm", "en", undefined, 3)).toBe("/en/fans/confirm?wait=3");
    expect(linkPagePath("confirm", "en", "")).toBe("/en/fans/confirm");
  });
});
