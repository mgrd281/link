import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { assertBookingsReady, type BookingsBuild } from "./build-guard";

/** A local or CI build (no Vercel, no launch) with bookings on and real accounts, changed by `overrides`. */
const build = (overrides: Partial<BookingsBuild> = {}): BookingsBuild => ({
  bookings: "1",
  accounts: true,
  emailTransport: "tem",
  vercel: undefined,
  vercelEnv: undefined,
  launch: undefined,
  ...overrides,
});
const PRODUCTION = { vercel: "1", vercelEnv: "production" } as const;
const PREVIEW = { vercel: "1", vercelEnv: "preview" } as const;

describe("the bookings build guard (skeleton; ADR 0110 §16)", () => {
  it("refuses bookings with real accounts and the console transport (unset, empty or named)", () => {
    for (const emailTransport of [undefined, "", "  ", "console"]) {
      expect(() => assertBookingsReady(build({ emailTransport })), JSON.stringify(emailTransport)).toThrow(/NEXT_PUBLIC_BOOKINGS=1 with real accounts needs EMAIL_TRANSPORT=tem/);
    }
    for (const emailTransport of ["TEM", "smtp"]) expect(() => assertBookingsReady(build({ emailTransport })), emailTransport).toThrow(/needs EMAIL_TRANSPORT=tem/);
  });

  it("lets tem through everywhere, and capture only in a local or CI build", () => {
    for (const where of [{}, PREVIEW, PRODUCTION, { launch: "1" }]) {
      for (const emailTransport of ["tem", " tem "]) expect(() => assertBookingsReady(build({ ...where, emailTransport })), `${emailTransport} ${JSON.stringify(where)}`).not.toThrow();
    }
    expect(() => assertBookingsReady(build({ emailTransport: "capture" }))).not.toThrow();
  });

  it("refuses capture in production, in a launch build and on any Vercel build: it sends nothing there", () => {
    for (const where of [PRODUCTION, { vercelEnv: "production" }, { launch: "1" }, PREVIEW, { vercel: "1" }]) {
      expect(() => assertBookingsReady(build({ ...where, emailTransport: "capture" })), JSON.stringify(where)).toThrow(/needs EMAIL_TRANSPORT=tem .* not "capture" on Vercel or in production/);
    }
  });

  it("refuses bookings in a production build without real accounts: never over the demo deployment", () => {
    for (const where of [PRODUCTION, { vercelEnv: "production" }, { launch: "1" }]) {
      for (const emailTransport of [undefined, "tem", "capture"]) {
        expect(() => assertBookingsReady(build({ ...where, accounts: false, emailTransport })), `${JSON.stringify(where)} ${String(emailTransport)}`).toThrow(/needs real accounts \(Buchungen brauchen echte Konten\)/);
      }
    }
  });

  it("lets a preview, CI or local demo build (no real accounts) show the bookings with the flag", () => {
    for (const where of [{}, PREVIEW, { vercel: "1" }]) {
      expect(() => assertBookingsReady(build({ ...where, accounts: false, emailTransport: undefined })), JSON.stringify(where)).not.toThrow();
    }
  });

  it("checks nothing while bookings are off, production included", () => {
    for (const bookings of [undefined, "", "0", "true", "on"]) {
      for (const where of [{}, PRODUCTION, { launch: "1" }]) {
        expect(() => assertBookingsReady(build({ ...where, bookings, accounts: false, emailTransport: undefined })), `${String(bookings)} ${JSON.stringify(where)}`).not.toThrow();
        expect(() => assertBookingsReady(build({ ...where, bookings, emailTransport: "capture" })), `${String(bookings)} ${JSON.stringify(where)}`).not.toThrow();
      }
    }
  });

  it("is appended to BUILD_GUARDS with the flag, the accounts, the transport and where the build runs", () => {
    const config = readFileSync(path.resolve(import.meta.dirname, "../../../next.config.ts"), "utf8");
    const list = config.slice(config.indexOf("const BUILD_GUARDS"), config.indexOf("\n];", config.indexOf("const BUILD_GUARDS")));
    expect(list).toContain("assertBookingsReady({");
    expect(list).toMatch(/bookings: process\.env\.NEXT_PUBLIC_BOOKINGS/);
    expect(list).toMatch(/accounts: supabaseEnabled/);
    expect(list).toMatch(/emailTransport: process\.env\.EMAIL_TRANSPORT/);
    expect(list).toMatch(/vercel: process\.env\.VERCEL\b/);
    expect(list).toMatch(/vercelEnv: process\.env\.VERCEL_ENV/);
    expect(list).toMatch(/launch: process\.env\.LAUNCH/);
  });
});
