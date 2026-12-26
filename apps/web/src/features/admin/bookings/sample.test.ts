import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { normaliseReference } from "@/features/bookings/reference";

import { sampleCustomers } from "../customers/sample";
import { maskEmail, maskName, seedBookings } from "./sample";
import { mayResend, readAccount, readBooking, readContact, readFound, readSummary } from "./types";

/*
 * The demo of Buchungen (contract B8 §4.12): made-up people, answers of the same shape as the database's, and counts
 * that are the bookings one can open.
 */

const NOW = Date.parse("2026-12-24T12:00:00Z");
let demo = seedBookings(NOW);
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  demo = seedBookings(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const MORITZ = "cus_f0dc7448ec7816";
const NOAH = "cus_d3459fd06f6469";
const LEA = "cus_e1c0de82372f2e";
const REFERENCES = ["LY-4K7QX2", "LY-8M2RT5", "LY-2V9HC7", "LY-6P3WN8", "LY-5D1JK4", "LY-7G0SB3", "LY-9T6XE1", "LY-3C8ZQ6", "LY-1A4FM6", "LY-1B5GN7", "LY-1C6HP8"];
const record = (reference: string) => {
  const found = demo.booking(reference);
  if (!found) throw new Error(reference);
  return found;
};
const all = () => demo.references().map(record);

describe("the bookings", () => {
  it("are the eleven of the contract, each with a reference as the database spells it", () => {
    expect([...demo.references()].sort()).toEqual([...REFERENCES].sort());
    expect(new Set(demo.references()).size).toBe(REFERENCES.length);
    for (const reference of demo.references()) expect(normaliseReference(reference)).toBe(reference);
    expect(demo.booking("LY-000000")).toBeNull();
  });

  it("read as the database's answers do", () => {
    for (const booking of all()) expect(readBooking(booking), booking.reference).toEqual(booking);
    for (const customer of [MORITZ, NOAH, LEA, "somebody"]) expect(readAccount(demo.account(customer)), customer).toEqual(demo.account(customer));
    expect(readSummary(demo.summary())).toEqual(demo.summary());
    expect(readFound(demo.find("jonas.weber@example.com"))).toEqual(demo.find("jonas.weber@example.com"));
    expect(readContact(demo.contact("LY-4K7QX2"))).toEqual(demo.contact("LY-4K7QX2"));
  });

  it("show each state of the list", () => {
    const status = Object.fromEntries(all().map((booking) => [booking.reference, booking.status]));
    expect(status).toEqual({
      "LY-4K7QX2": "confirmed",
      "LY-8M2RT5": "requested",
      "LY-2V9HC7": "confirmed",
      "LY-6P3WN8": "confirmed",
      "LY-5D1JK4": "confirmed",
      "LY-7G0SB3": "cancelled_visitor",
      "LY-9T6XE1": "completed",
      "LY-3C8ZQ6": "no_show",
      "LY-1A4FM6": "confirmed",
      "LY-1B5GN7": "confirmed",
      "LY-1C6HP8": "confirmed",
    });
    expect(record("LY-9T6XE1")).toMatchObject({ visitor: null, visitorGone: "retention", visitorHears: false, cancellable: false });
    expect(record("LY-5D1JK4")).toMatchObject({ source: "owner", visitorHears: false, mails: [] });
    expect(record("LY-5D1JK4").visitor?.email).toBeNull();
    expect(record("LY-2V9HC7").events.filter((event) => event.action === "moved")).toHaveLength(1);
    expect(record("LY-7G0SB3").events.map((event) => event.action)).toEqual(["created", "code_confirmed", "cancelled", "withdrawn"]);
    expect(record("LY-2V9HC7").mails.some((mail) => mail.kind === "reminder" && mail.state === "queued")).toBe(true);
  });

  it("offers one e-mail to send again: the confirmation that bounced", () => {
    const offered = all().flatMap((booking) => booking.mails.filter((mail) => mayResend(mail, booking.mails)).map((mail) => [booking.reference, mail.kind, mail.delivery]));
    expect(offered).toContainEqual(["LY-4K7QX2", "confirmation", "undeliverable"]);
    // Nothing of an appointment that is over.
    expect(offered.some(([reference]) => ["LY-7G0SB3", "LY-9T6XE1", "LY-3C8ZQ6"].includes(String(reference)))).toBe(false);
  });
});

describe("the people", () => {
  it("are made up: every address is one of example.com", () => {
    const contacts = demo.references().map((reference) => demo.contact(reference));
    const addresses = contacts.flatMap((contact) => contact?.email ?? []);
    expect(addresses.length).toBeGreaterThan(5);
    for (const address of addresses) expect(address).toMatch(/@example\.com$/);
    // The Federal Network Agency keeps 030 23125 000 to 999 for films and books: they reach nobody.
    for (const contact of contacts) if (contact?.phone) expect(contact.phone).toMatch(/^\+49 30 23125 \d{3}$/);
  });

  it("are masked as the database masks them, and never in clear in a record", () => {
    expect(maskName("Jonas Weber")).toBe("J•••");
    expect(maskEmail("jonas@gmail.com")).toBe("j•••@g•••");
    for (const booking of all()) {
      const contact = demo.contact(booking.reference);
      if (contact === null) {
        expect(booking.visitor).toBeNull();
        continue;
      }
      expect(booking.visitor).toEqual({ name: maskName(contact.name), email: contact.email === null ? null : maskEmail(contact.email) });
      const shown = JSON.stringify(booking);
      for (const clear of [contact.name, contact.email, contact.phone]) if (clear) expect(shown).not.toContain(clear);
    }
  });

  it("are found by their address, however it is typed, the latest first", () => {
    for (const typed of ["jonas.weber@example.com", "  Jonas.Weber@Example.com "]) {
      const found = demo.find(typed);
      expect(found.total).toBe(2);
      expect(found.bookings.map((booking) => booking.reference)).toEqual(["LY-6P3WN8", "LY-4K7QX2"]);
      expect(JSON.stringify(found)).not.toContain("weber");
    }
    expect(demo.find("nobody@example.com")).toEqual({ total: 0, bookings: [] });
  });
});

describe("the pages", () => {
  it("belong to customers the console lists", () => {
    const customers = sampleCustomers(NOW);
    for (const [id, username] of [
      [MORITZ, "moritzlange164"],
      [NOAH, "noahkruger"],
      // The page of the fifth sample report: looked up by its name, it is there too.
      [LEA, "leawagner"],
    ]) expect(customers.find((customer) => customer.id === id)?.username).toBe(username);
    for (const booking of all()) expect([MORITZ, NOAH, LEA]).toContain(booking.creator.id);
  });

  it("count the bookings one can open", () => {
    const wanted = { [MORITZ]: [3, 1], [NOAH]: [2, 0], [LEA]: [3, 0] };
    for (const [customer, [upcoming, requests]] of Object.entries(wanted)) {
      const own = all().filter((booking) => booking.creator.id === customer);
      const ahead = own.filter((booking) => ["requested", "confirmed"].includes(booking.status) && Date.parse(booking.startsAt) > NOW);
      const month = own.filter((booking) => booking.source === "visitor" && Date.parse(booking.createdAt) >= NOW - 30 * 86_400_000);
      expect(ahead).toHaveLength(upcoming ?? 0);
      expect(demo.account(customer)).toMatchObject({ configured: true, enabled: true, upcoming, requests, created30: month.length });
    }
    expect(demo.account(MORITZ).services.map((service) => service.active)).toEqual([true, true, false]);
    expect(demo.account(NOAH).calendars.map((calendar) => calendar.state)).toEqual(["ok", "stale"]);
    expect(demo.account(LEA).calendars).toEqual([]);
  });

  it("are not set up for anybody else", () => {
    expect(demo.account("somebody")).toEqual({
      configured: false, enabled: false, hidden: false, stopped: false, timeZone: null, services: [], calendars: [], upcoming: 0, requests: 0, created30: 0,
    });
  });
});

describe("the figures", () => {
  it("are the fixed ones, and their calendars are the pages' own", () => {
    const { bookings, creatorsOn, calendars, days } = demo.summary();
    expect({ days, bookings, creatorsOn }).toEqual({ days: 30, bookings: { created: 31, cancelled: 4, ended: 24, noShow: 2 }, creatorsOn: 3 });
    const states = [MORITZ, NOAH, LEA].flatMap((customer) => demo.account(customer).calendars.map((calendar) => calendar.state));
    expect(calendars).toEqual({ connected: states.length, stale: states.filter((state) => state === "stale").length, broken: 0, brokenLately: 0 });
  });

  it("list e-mails with problems that open a booking, and one of a withdrawal that belongs to none", () => {
    const { problems, mails } = demo.summary();
    expect(problems.map((problem) => problem.reference)).toContain("LY-4K7QX2");
    expect(problems).toHaveLength(mails.failed + mails.undeliverable + mails.unknown);
    expect(problems.filter((problem) => problem.reference === null).map((problem) => problem.kind)).toEqual(["withdrawal"]);
    for (const { reference, kind, state } of problems) if (reference !== null) expect(record(reference).mails.some((mail) => mail.kind === kind && mail.state === state)).toBe(true);
  });
});

describe("what the team does there", () => {
  it("cancels one booking: the person hears of it only with an address that was written to", () => {
    const before = record("LY-4K7QX2");
    expect(demo.cancel("LY-4K7QX2")).toBe(true);
    const after = record("LY-4K7QX2");
    expect(after).toMatchObject({ status: "cancelled_owner", cancellable: false });
    expect(after.events.at(-1)).toMatchObject({ actor: "team", action: "cancelled", oldStartsAt: before.startsAt });
    expect(after.mails.filter((mail) => mail.state === "queued").map((mail) => [mail.kind, mail.recipient])).toEqual([["cancelled", "visitor"], ["owner_cancelled", "owner"]]);
    expect(demo.cancel("LY-5D1JK4")).toBe(false);
    expect(record("LY-5D1JK4").mails.map((mail) => mail.recipient)).toEqual(["owner"]);
    // The database refuses one that does not stand any more; the demo leaves it as it is.
    expect(demo.cancel("LY-7G0SB3")).toBe(false);
    expect(record("LY-7G0SB3").status).toBe("cancelled_visitor");
  });

  it("sends an e-mail again: it waits, and the day's allowance goes down", () => {
    const mail = record("LY-4K7QX2").mails.find((entry) => entry.delivery === "undeliverable");
    demo.resend("LY-4K7QX2", mail?.id ?? "");
    const after = record("LY-4K7QX2");
    expect(after.resendsLeft).toBe(2);
    expect(after.events.at(-1)).toMatchObject({ actor: "team", action: "resent" });
    expect(after.mails.find((entry) => entry.id === mail?.id)).toMatchObject({ state: "queued", delivery: null, sentAt: null });
    expect(demo.summary().problems.map((problem) => problem.reference)).not.toContain("LY-4K7QX2");
  });

  it("cancels everything ahead of one page, and nothing of the others", () => {
    expect(demo.cancelFuture(MORITZ)).toBe(3);
    expect(demo.account(MORITZ)).toMatchObject({ upcoming: 0, requests: 0 });
    expect(demo.account(NOAH).upcoming).toBe(2);
    expect(record("LY-9T6XE1").status).toBe("completed");
    expect(demo.cancelFuture(MORITZ)).toBe(0);
    expect(demo.cancelFuture("somebody")).toBe(0);
  });

  it("hands out copies: what a screen holds never changes under it", () => {
    const before = structuredClone(record("LY-4K7QX2"));
    const held = record("LY-4K7QX2");
    demo.cancel("LY-4K7QX2");
    expect(held).toEqual(before);
  });
});

it("is one demo until the page is loaded again", async () => {
  vi.resetModules();
  const first = await import("./sample");
  first.bookingsDemo().cancelFuture(LEA);
  expect((await import("./sample")).bookingsDemo().account(LEA).upcoming).toBe(0);
  vi.resetModules();
  expect((await import("./sample")).bookingsDemo().account(LEA).upcoming).toBe(3);
});
