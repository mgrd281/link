import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { assertBookingsReady, TOKEN_SECRET_MIN_BYTES, type BookingsBuild } from "./build-guard";
import { MIN_SECRET_BYTES } from "./server/tokens";

const SECRET = "a-booking-token-secret-of-48-bytes-for-the-tests";
const SCW = { secretKey: "scw-secret", projectId: "scw-project", region: "fr-par" };

/**
 * A local or CI build (no Vercel, no launch) with bookings on, real accounts and every booking variable set, changed
 * by `overrides`.
 */
const build = (overrides: Partial<BookingsBuild> = {}): BookingsBuild => ({
  bookings: "1",
  accounts: true,
  emailTransport: "tem",
  vercel: undefined,
  vercelEnv: undefined,
  launch: undefined,
  serviceKey: "sb_secret_local",
  tokenSecret: SECRET,
  previousTokenSecret: undefined,
  maintenanceSecret: "local-maint",
  ipSalt: "local-test",
  emailFrom: "termine@mail.linkyo.app",
  scw: SCW,
  ...overrides,
});
const PRODUCTION = { vercel: "1", vercelEnv: "production" } as const;
const PREVIEW = { vercel: "1", vercelEnv: "preview" } as const;

describe("the bookings build guard (ADR 0110 §16)", () => {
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

  it("refuses real accounts without the service-role key, the booking secret, the maintenance secret, the salt or the sender, naming each", () => {
    const names: [keyof BookingsBuild, string][] = [
      ["serviceKey", "SUPABASE_SECRET_KEY"],
      ["tokenSecret", "BOOKING_TOKEN_SECRET"],
      ["maintenanceSecret", "MAINTENANCE_SECRET"],
      ["ipSalt", "AI_IP_SALT_SECRET"],
      ["emailFrom", "BOOKING_EMAIL_FROM"],
    ];
    for (const [key, name] of names) {
      for (const value of [undefined, "", "  "]) {
        expect(() => assertBookingsReady(build({ [key]: value })), `${name} ${JSON.stringify(value)}`).toThrow(new RegExp(`needs ${name} \\(ADR 0110 §16\\)`));
      }
    }
    expect(() => assertBookingsReady(build({ serviceKey: undefined, ipSalt: "" }))).toThrow(/needs SUPABASE_SECRET_KEY, AI_IP_SALT_SECRET \(/);
  });

  it("never says a secret's value, only its name", () => {
    const leaks = [build({ tokenSecret: "short-secret-value" }), build({ previousTokenSecret: SECRET }), build({ previousTokenSecret: "old-short-value" })];
    for (const candidate of leaks) {
      let message = "";
      try {
        assertBookingsReady(candidate);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).not.toBe("");
      for (const value of ["short-secret-value", SECRET, "old-short-value"]) expect(message).not.toContain(value);
    }
  });

  it("needs a booking secret of at least 32 bytes, counted in UTF-8, the same bound the routes use", () => {
    expect(TOKEN_SECRET_MIN_BYTES).toBe(MIN_SECRET_BYTES);
    expect(() => assertBookingsReady(build({ tokenSecret: "x".repeat(31) }))).toThrow(/BOOKING_TOKEN_SECRET must be at least 32 bytes/);
    expect(() => assertBookingsReady(build({ tokenSecret: "x".repeat(32) }))).not.toThrow();
    // Sixteen two-byte letters are 32 bytes.
    expect(() => assertBookingsReady(build({ tokenSecret: "ä".repeat(16) }))).not.toThrow();
    expect(() => assertBookingsReady(build({ tokenSecret: "ä".repeat(15) }))).toThrow(/at least 32 bytes/);
  });

  it("checks the previous secret during a rotation: at least 32 bytes and not the current one; unset is fine", () => {
    for (const previousTokenSecret of [undefined, "", "another-secret-of-more-than-thirty-two-bytes"]) {
      expect(() => assertBookingsReady(build({ previousTokenSecret })), String(previousTokenSecret)).not.toThrow();
    }
    expect(() => assertBookingsReady(build({ previousTokenSecret: "too-short" }))).toThrow(/BOOKING_TOKEN_SECRET_PREVIOUS must be at least 32 bytes/);
    expect(() => assertBookingsReady(build({ previousTokenSecret: SECRET }))).toThrow(/BOOKING_TOKEN_SECRET_PREVIOUS equals BOOKING_TOKEN_SECRET/);
  });

  it("needs a bare sender address: the invites' organizer and the signed From", () => {
    for (const emailFrom of ["termine@mail.linkyo.app", " termine@mail.example.de "]) expect(() => assertBookingsReady(build({ emailFrom })), emailFrom).not.toThrow();
    for (const emailFrom of ["Linkyo <termine@mail.linkyo.app>", "termine", "termine@localhost", "a b@mail.linkyo.app", "termine@mail.linkyo.app, x@y.de"]) {
      expect(() => assertBookingsReady(build({ emailFrom })), emailFrom).toThrow(/BOOKING_EMAIL_FROM must be a bare address/);
    }
  });

  it("needs Scaleway's settings for tem in a production build, and only there", () => {
    for (const where of [PRODUCTION, { launch: "1" }]) {
      expect(() => assertBookingsReady(build({ ...where })), JSON.stringify(where)).not.toThrow();
      expect(() => assertBookingsReady(build({ ...where, scw: { ...SCW, secretKey: undefined } }))).toThrow(/needs SCW_SECRET_KEY: booking e-mails/);
      expect(() => assertBookingsReady(build({ ...where, scw: { secretKey: "", projectId: " ", region: undefined } }))).toThrow(/needs SCW_SECRET_KEY, SCW_PROJECT_ID, SCW_REGION/);
    }
    for (const where of [{}, PREVIEW]) {
      expect(() => assertBookingsReady(build({ ...where, scw: { secretKey: undefined, projectId: undefined, region: undefined } })), JSON.stringify(where)).not.toThrow();
    }
  });

  it("asks a demo build (no real accounts) for none of the booking variables", () => {
    const bare = build({ accounts: false, emailTransport: undefined, serviceKey: undefined, tokenSecret: undefined, maintenanceSecret: undefined, ipSalt: undefined, emailFrom: undefined, scw: { secretKey: undefined, projectId: undefined, region: undefined } });
    for (const where of [{}, PREVIEW]) expect(() => assertBookingsReady({ ...bare, ...where }), JSON.stringify(where)).not.toThrow();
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
    expect(list).toMatch(/serviceKey: process\.env\.SUPABASE_SECRET_KEY \?\? process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
    expect(list).toMatch(/tokenSecret: process\.env\.BOOKING_TOKEN_SECRET,/);
    expect(list).toMatch(/previousTokenSecret: process\.env\.BOOKING_TOKEN_SECRET_PREVIOUS/);
    expect(list).toMatch(/maintenanceSecret: process\.env\.MAINTENANCE_SECRET/);
    expect(list).toMatch(/ipSalt: process\.env\.AI_IP_SALT_SECRET/);
    expect(list).toMatch(/emailFrom: process\.env\.BOOKING_EMAIL_FROM/);
    expect(list).toMatch(/scw: \{ secretKey: process\.env\.SCW_SECRET_KEY, projectId: process\.env\.SCW_PROJECT_ID, region: process\.env\.SCW_REGION \}/);
  });

  it("lists every booking variable in .env.example without a value", () => {
    const example = readFileSync(path.resolve(import.meta.dirname, "../../../../../.env.example"), "utf8");
    for (const name of ["BOOKING_TOKEN_SECRET", "BOOKING_TOKEN_SECRET_PREVIOUS", "BOOKING_EMAIL_FROM"]) {
      expect(example, name).toMatch(new RegExp(`^${name}=(\\s|$)`, "m"));
    }
  });
});
