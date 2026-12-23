import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { FIND_MAX, SUMMARY_MAX_DAYS, TEAM_HOUR_LIMIT, TEAM_REASONS } from "./contract";

const sql = readFileSync(join(process.cwd(), "../../supabase/migrations/20261225100000_booking_team.sql"), "utf8");
/** A function of the migration, from its `create` to the end of its body. */
const body = (name: string): string => {
  const at = sql.indexOf(`create function public.${name}(`);
  expect(at, name).toBeGreaterThan(-1);
  const open = sql.indexOf("$$", at);
  return sql.slice(at, sql.indexOf("$$;", open));
};
const occurrences = (text: string, part: string) => text.split(part).length - 1;

describe("the contract matches 20261225100000_booking_team.sql", () => {
  it("names the same reasons, limits and windows", () => {
    const list = TEAM_REASONS.map((reason) => `'${reason}'`).join(", ");
    for (const name of ["admin_booking_contact", "admin_booking_cancel"]) expect(body(name), name).toContain(`coalesce(reason, '') not in (${list})`);
    expect(body("admin_booking_contact")).toContain(`booking_team_limit('booking.contact_viewed', ${String(TEAM_HOUR_LIMIT)})`);
    expect(body("admin_booking_find")).toContain(`booking_team_limit('booking.find', ${String(TEAM_HOUR_LIMIT)})`);
    expect(body("admin_booking_find")).toContain(`limit ${String(FIND_MAX)})`);
    expect(body("admin_bookings_summary")).toContain(`days not between 1 and ${String(SUMMARY_MAX_DAYS)}`);
  });

  it("asks for the permission first, and for a fresh code right after it", () => {
    const strict = ["admin_booking_contact", "admin_booking_find", "admin_booking_cancel", "admin_bookings_cancel_future"];
    for (const name of [...strict, "admin_booking_resend"]) {
      expect(body(name), name).toMatch(/begin\n {2}perform public\.require_permission\('bookings\.manage'\);\n/);
      expect(occurrences(body(name), "require_step_up(true)"), name).toBe(strict.includes(name) ? 1 : 0);
    }
    for (const name of strict) expect(body(name), name).toMatch(/require_permission\('bookings\.manage'\);\n {2}perform public\.require_step_up\(true\);\n/);
    for (const name of ["admin_bookings_summary", "admin_bookings_account", "admin_booking"]) {
      expect(body(name), name).toMatch(/begin\n {2}perform public\.require_permission\('bookings\.view'\);\n/);
    }
  });

  it("gives a visitor's details in clear in one function only", () => {
    const clear = /'(name|email|phone)', b\.visitor_(name|email::text|phone)/g;
    expect([...body("admin_booking_contact").matchAll(clear)].map(([, key]) => key)).toEqual(["name", "email", "phone"]);
    for (const name of ["admin_bookings_summary", "admin_bookings_account", "admin_booking", "admin_booking_find", "admin_booking_resend", "admin_booking_cancel", "admin_bookings_cancel_future"]) {
      expect(body(name), name).not.toMatch(clear);
      expect(body(name), name).not.toMatch(/'[A-Za-z]+', (public\.)?b\.(visitor_(address|note)|cancel_reason|place_detail|email_hmac|email_global_hmac)[,)]/);
    }
  });

  it("keeps visitors out of the activity log", () => {
    const logged = [...sql.matchAll(/perform public\.audit\('booking\.[^;]+;/g)].map(([entry]) => entry);
    expect(logged).toHaveLength(5);
    for (const entry of logged) expect(entry).not.toMatch(/visitor_|address|email|cancel_reason/);
  });
});
