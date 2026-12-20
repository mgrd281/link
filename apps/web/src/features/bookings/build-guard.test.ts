import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { assertBookingsReady } from "./build-guard";

describe("the bookings build guard (skeleton; ADR 0110 §16)", () => {
  it("refuses bookings with real accounts and the console transport (unset, empty or named)", () => {
    for (const emailTransport of [undefined, "", "  ", "console"]) {
      expect(() => assertBookingsReady({ bookings: "1", accounts: true, emailTransport }), JSON.stringify(emailTransport)).toThrow(/NEXT_PUBLIC_BOOKINGS=1 with real accounts needs EMAIL_TRANSPORT=tem/);
    }
    for (const emailTransport of ["TEM", "smtp"]) expect(() => assertBookingsReady({ bookings: "1", accounts: true, emailTransport }), emailTransport).toThrow(/needs EMAIL_TRANSPORT=tem/);
  });

  it("lets a transport that sends through", () => {
    for (const emailTransport of ["tem", "capture", " tem "]) expect(() => assertBookingsReady({ bookings: "1", accounts: true, emailTransport }), emailTransport).not.toThrow();
  });

  it("checks nothing while bookings are off, or in the demo (no real accounts)", () => {
    for (const bookings of [undefined, "", "0", "true", "on"]) expect(() => assertBookingsReady({ bookings, accounts: true, emailTransport: undefined }), String(bookings)).not.toThrow();
    expect(() => assertBookingsReady({ bookings: "1", accounts: false, emailTransport: undefined })).not.toThrow();
  });

  it("is appended to BUILD_GUARDS with the flag, the accounts and the transport", () => {
    const config = readFileSync(path.resolve(import.meta.dirname, "../../../next.config.ts"), "utf8");
    const list = config.slice(config.indexOf("const BUILD_GUARDS"), config.indexOf("\n];", config.indexOf("const BUILD_GUARDS")));
    expect(list).toContain("assertBookingsReady({");
    expect(list).toMatch(/bookings: process\.env\.NEXT_PUBLIC_BOOKINGS/);
    expect(list).toMatch(/accounts: supabaseEnabled/);
    expect(list).toMatch(/emailTransport: process\.env\.EMAIL_TRANSPORT/);
  });
});
