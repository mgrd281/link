import { describe, expect, it } from "vitest";

import { eventFeedsEnabled, TICKETMASTER_DEFAULT_BASE, ticketmasterBase } from "./config";

/** The switch (ADR 0104): real accounts, a key and an allowed base address; the base is Ticketmaster or a local mock. */

const KEY = { TICKETMASTER_API_KEY: "tm-local-test" };

describe("eventFeedsEnabled", () => {
  it("runs only with real accounts and a key that is not empty", () => {
    expect(eventFeedsEnabled(KEY, true)).toBe(true);
    expect(eventFeedsEnabled(KEY, false)).toBe(false);
    expect(eventFeedsEnabled({}, true)).toBe(false);
    expect(eventFeedsEnabled({ TICKETMASTER_API_KEY: "" }, true)).toBe(false);
    expect(eventFeedsEnabled({ TICKETMASTER_API_KEY: "   " }, true)).toBe(false);
  });

  it("is off when the base address is refused", () => {
    expect(eventFeedsEnabled({ ...KEY, TICKETMASTER_API_BASE: "http://127.0.0.1:55301/discovery/v2" }, true)).toBe(true);
    expect(eventFeedsEnabled({ ...KEY, TICKETMASTER_API_BASE: "http://127.0.0.1:55301/discovery/v2", VERCEL: "1" }, true)).toBe(false);
    expect(eventFeedsEnabled({ ...KEY, TICKETMASTER_API_BASE: "https://proxy.example.com/discovery/v2" }, true)).toBe(false);
  });
});

describe("ticketmasterBase", () => {
  it("is Ticketmaster's own API by default", () => {
    expect(TICKETMASTER_DEFAULT_BASE).toBe("https://app.ticketmaster.com/discovery/v2");
    expect(ticketmasterBase({})).toBe(TICKETMASTER_DEFAULT_BASE);
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "" })).toBe(TICKETMASTER_DEFAULT_BASE);
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "", VERCEL: "1" })).toBe(TICKETMASTER_DEFAULT_BASE);
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "https://app.ticketmaster.com/discovery/v2/", VERCEL: "1" })).toBe(TICKETMASTER_DEFAULT_BASE);
  });

  it("allows a mock on this machine while not on Vercel", () => {
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "http://127.0.0.1:55301/discovery/v2" })).toBe("http://127.0.0.1:55301/discovery/v2");
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "http://localhost:54397/discovery/v2/" })).toBe("http://localhost:54397/discovery/v2");
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "http://[::1]:54397/discovery/v2" })).toBe("http://[::1]:54397/discovery/v2");
  });

  it("refuses a mock on Vercel and every other host or form", () => {
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "http://127.0.0.1:55301/discovery/v2", VERCEL: "1" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "https://proxy.example.com/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "http://app.ticketmaster.com/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "https://app.ticketmaster.com.evil.example/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "https://user:pass@app.ticketmaster.com/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "https://app.ticketmaster.com:8443/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "https://app.ticketmaster.com/discovery/v2?apikey=x" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "http://10.0.0.5/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "ftp://127.0.0.1/discovery/v2" })).toBeNull();
    expect(ticketmasterBase({ TICKETMASTER_API_BASE: "not a url" })).toBeNull();
  });
});
