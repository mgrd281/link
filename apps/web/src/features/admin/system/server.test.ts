import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";

/**
 * The part of the owner's System card that only the server knows (H3.3): yes, no or a word for each switch, never a
 * value of the environment.
 */
const build = vi.hoisted(() => ({ accounts: true, errorReports: true, bookings: false, publishing: false, payments: "off" }));
vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return build.accounts;
  },
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get errorReportsEnabled() {
    return build.errorReports;
  },
  get bookingsEnabled() {
    return build.bookings;
  },
  get manualPublishingEnabled() {
    return build.publishing;
  },
  get paymentsMode() {
    return build.payments;
  },
}));

const { systemSite } = await import("./server");

const TEM = { EMAIL_TRANSPORT: "tem", SCW_SECRET_KEY: "scw-key", SCW_PROJECT_ID: "scw-project", SCW_REGION: "fr-par", EMAIL_FROM: "Linkyo <hallo@example.com>" };

beforeEach(() => {
  Object.assign(build, { accounts: true, errorReports: true, bookings: false, publishing: false, payments: "off" });
});

describe("systemSite: e-mail", () => {
  it.each<[string, Record<string, string>, string]>([
    ["unset", {}, "off"],
    ["console", { EMAIL_TRANSPORT: "console" }, "off"],
    ["capture", { EMAIL_TRANSPORT: "capture" }, "test"],
    ["capture on Vercel, where that sender refuses every e-mail", { EMAIL_TRANSPORT: "capture", VERCEL: "1" }, "broken"],
    ["tem with all its settings", TEM, "sending"],
    ["tem without EMAIL_FROM", { ...TEM, EMAIL_FROM: "" }, "broken"],
    ["tem without its key", { ...TEM, SCW_SECRET_KEY: "" }, "broken"],
    ["a transport nobody knows", { EMAIL_TRANSPORT: "smtp" }, "broken"],
    ["live payments without a transport that sends", { NEXT_PUBLIC_PAYMENTS: "live" }, "broken"],
  ])("%s", (_, env, expected) => {
    expect(systemSite(env).email).toBe(expected);
  });

  it("knows whether the booking e-mails have a sender", () => {
    expect(systemSite(TEM).bookingEmail).toBe(false);
    expect(systemSite({ ...TEM, BOOKING_EMAIL_FROM: "termine@example.com" }).bookingEmail).toBe(true);
    expect(systemSite({ EMAIL_TRANSPORT: "smtp", BOOKING_EMAIL_FROM: "termine@example.com" }).bookingEmail).toBe(false);
  });
});

describe("systemSite: the switches", () => {
  it("takes the server key under both names", () => {
    expect(systemSite({}).serverKey).toBe(false);
    expect(systemSite({ SUPABASE_SECRET_KEY: "" }).serverKey).toBe(false);
    expect(systemSite({ SUPABASE_SECRET_KEY: "sb_secret_x" }).serverKey).toBe(true);
    expect(systemSite({ SUPABASE_SERVICE_ROLE_KEY: "eyJ" }).serverKey).toBe(true);
  });

  it("says failure reports are on only with real accounts", () => {
    expect(systemSite({}).errorReports).toBe(true);
    build.accounts = false;
    expect(systemSite({}).errorReports).toBe(false);
    build.accounts = true;
    build.errorReports = false;
    expect(systemSite({}).errorReports).toBe(false);
  });

  it("takes the rest from the build and the environment", () => {
    expect(systemSite({})).toMatchObject({ bookings: false, publishing: false, payments: "off", reminders: false, tourDates: false });
    Object.assign(build, { bookings: true, publishing: true, payments: "test" });
    expect(systemSite({ LINKYO_BOOKING_REMINDERS: "on", TICKETMASTER_API_KEY: "key" })).toMatchObject({ bookings: true, publishing: true, payments: "test", reminders: true, tourDates: true });
  });
});

describe("systemSite: what leaves the server", () => {
  it("holds no value of any variable, nor its length", () => {
    const names = [
      "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SCW_SECRET_KEY", "SCW_PROJECT_ID", "SCW_REGION", "EMAIL_FROM", "MAINTENANCE_SECRET", "CRON_SECRET",
      "BOOKING_WORKER_SECRET", "BOOKING_TOKEN_SECRET", "TICKETMASTER_API_KEY", "EMAIL_CAPTURE_DIR",
    ];
    const env = { ...Object.fromEntries(names.map((name) => [name, `marker-${name}`])), EMAIL_TRANSPORT: "tem", BOOKING_EMAIL_FROM: "marker@example.com", LINKYO_BOOKING_REMINDERS: "on" };
    const site = systemSite(env);
    expect(site).toMatchObject({ serverKey: true, email: "sending", bookingEmail: true, tourDates: true });
    expect(JSON.stringify(site)).not.toMatch(/marker/i);
    expect(Object.keys(site).sort()).toEqual(["bookingEmail", "bookings", "email", "errorReports", "payments", "publishing", "reminders", "serverKey", "statistics", "tourDates"]);
    for (const value of Object.values(site)) expect(["boolean", "string"]).toContain(typeof value);
  });
});
