import { describe, expect, it, vi } from "vitest";

import { safeNext, withNext } from "@/features/account/auth/shared";

import { connectHref, connectId, isConnectPath, opensBeforeWelcome } from "./before-welcome";

// Sign-in's hooks module also holds `safeNext` and `withNext`; its router is not needed here (it needs Next's runtime).
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace: () => undefined }), Link: () => null, usePathname: () => "/" }));

/**
 * The way of someone new from their AI assistant into Linkyo (ADR 0144): which dashboard addresses open before the
 * welcome flow, what sign-in carries along, and what the checkout brings back.
 */
const ID = "Ab0_-".repeat(6) + "xy";

describe("the addresses that open before the welcome flow", () => {
  it("are the consent screen and a suggestion's review, nothing else", () => {
    expect(ID).toHaveLength(32);
    expect(isConnectPath(`/app/connect/${ID}`)).toBe(true);
    expect(opensBeforeWelcome(`/app/connect/${ID}`)).toBe(true);
    expect(opensBeforeWelcome("/app/suggestions/4f9c1b2e-0d3a-4c5b-8e6f-7a8b9c0d1e2f")).toBe(true);
    for (const path of ["/app", "/app/editor", "/app/settings/assistants", "/app/connect", "/app/connect/", "/app/connect/short", `/app/connect/${ID}/more`, `/app/connect/${ID}x`, "/app/suggestions/", "/app/suggestions/a/b", `//evil.example/app/connect/${ID}`]) {
      expect(opensBeforeWelcome(path), path).toBe(false);
    }
  });
});

describe("sign-in and sign-up", () => {
  it("hand each other the way back, and only a safe one", () => {
    const back = `/app/connect/${ID}`;
    expect(safeNext(back)).toBe(back);
    expect(withNext("/login", back)).toBe(`/login?next=${encodeURIComponent(back)}`);
    expect(withNext("/signup", back)).toBe(`/signup?next=${encodeURIComponent(back)}`);
    expect(withNext("/login", "")).toBe("/login");
    expect(withNext("/login", "https://evil.example")).toBe("/login");
    expect(withNext("/signup", "//evil.example")).toBe("/signup");
  });
});

describe("the checkout's way back", () => {
  it("takes a request's id only, and marks the way back as paid", () => {
    expect(connectId(ID)).toBe(ID);
    for (const value of ["", null, undefined, "short", `${ID}&x=1`, `../${ID.slice(3)}`, "https://evil.example/aaaaaaaaaaa"]) expect(connectId(value), String(value)).toBeNull();
    expect(connectHref(ID)).toBe(`/app/connect/${ID}`);
    expect(connectHref(ID, { paid: true })).toBe(`/app/connect/${ID}?paid=1`);
  });
});
