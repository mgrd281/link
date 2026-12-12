import { describe, expect, it } from "vitest";

import { fanListEnabled } from "./config";

describe("fanListEnabled (ADR 0122)", () => {
  it("is on only with real accounts, LINKYO_FANS=on and e-mail that goes out", () => {
    expect(fanListEnabled({ LINKYO_FANS: "on", EMAIL_TRANSPORT: "tem" }, true)).toBe(true);
    expect(fanListEnabled({ LINKYO_FANS: "on", EMAIL_TRANSPORT: "capture", EMAIL_CAPTURE_DIR: "/tmp/mail" }, true)).toBe(true);
    // No accounts (the demo), no switch, a switch that is not exactly "on".
    expect(fanListEnabled({ LINKYO_FANS: "on", EMAIL_TRANSPORT: "tem" }, false)).toBe(false);
    expect(fanListEnabled({ EMAIL_TRANSPORT: "tem" }, true)).toBe(false);
    for (const value of ["1", "true", "ON", " on"]) expect(fanListEnabled({ LINKYO_FANS: value, EMAIL_TRANSPORT: "tem" }, true), value).toBe(false);
  });

  it("stays off while no e-mail would go out: the console stand-in, an unknown transport, the test mailbox on Vercel", () => {
    expect(fanListEnabled({ LINKYO_FANS: "on" }, true)).toBe(false);
    expect(fanListEnabled({ LINKYO_FANS: "on", EMAIL_TRANSPORT: "console" }, true)).toBe(false);
    expect(fanListEnabled({ LINKYO_FANS: "on", EMAIL_TRANSPORT: "smtp" }, true)).toBe(false);
    expect(fanListEnabled({ LINKYO_FANS: "on", EMAIL_TRANSPORT: "capture", VERCEL: "1" }, true)).toBe(false);
  });
});
