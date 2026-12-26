import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { bookingInvite } from "@/lib/ics";

import { EMAIL } from "./email-rule";

const TAKEN = ["vera@example.org", "Vera.Weber+termin@mail.example.org", "o'neil@example.org", "müller@bücher.example", "ليلى@example.org"];
const REFUSED = ["vera", "vera@", "@example.org", "vera@example", "vera@example.o", "ve ra@example.org", "<vera@example.org>", "Vera <vera@example.org>", "vera@example.org,", "vera@example.org;kim@example.org", "mailto:vera@example.org", "vera(privat)@example.org", '"vera"@example.org', "vera\\@example.org", "vera@[127.0.0.1]", "vera\u0007@example.org"];

describe("the address of a booking", () => {
  it("is one that an e-mail can go to", () => {
    for (const address of TAKEN) expect(EMAIL.test(address), address).toBe(true);
    for (const address of REFUSED) expect(EMAIL.test(address), address).toBe(false);
  });

  it("fits every invite: what a form takes, the attached calendar takes too", () => {
    const at = new Date("2027-03-10T09:00:00Z");
    const invite = (email: string) => () => bookingInvite({ method: "CANCEL", uid: "77777777-2222-4333-8444-555555555555", sequence: 1, stamp: at, start: at, end: new Date(at.getTime() + 3_600_000), summary: "S", location: "L", description: "D", organizer: { name: "O", email: "termine@mail.linkyo.app" }, attendee: { email } });
    for (const address of TAKEN) expect(invite(address), address).not.toThrow();
  });

  it("is the rule of the database, character for character", () => {
    const migration = readFileSync(join(process.cwd(), "../../supabase/migrations/20270103100000_booking_withdrawal.sql"), "utf8");
    const rules = [...migration.matchAll(/in_email !~ '([^']+)'/g)].map((match) => match[1] ?? "");
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      const inDatabase = new RegExp(rule.replaceAll("[:cntrl:]", "\\p{Cc}"), "u");
      for (const address of [...TAKEN, ...REFUSED]) expect(inDatabase.test(address), address).toBe(EMAIL.test(address));
    }
  });
});
