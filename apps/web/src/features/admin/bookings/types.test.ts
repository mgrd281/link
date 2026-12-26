import { describe, expect, it } from "vitest";

import { cancelText, intakeOf, mayResend, readAccount, readBooking, readContact, readFound, readSummary, REASONS, type TeamMail } from "./types";

/*
 * What the console reads of the database's answers (contract B8 §3.1): a full answer comes back as it is, and anything
 * of a wrong shape is no answer at all, never half of one.
 */

type Json = Record<string, unknown>;
/** The answer without one key, or with another value there. A path "calendars.stale" goes one level down. */
function change(from: Json, path: string, value?: unknown): Json {
  const [head = "", ...rest] = path.split(".");
  if (rest.length > 0) return { ...from, [head]: change(from[head] as Json, rest.join("."), value) };
  if (value !== undefined) return { ...from, [head]: value };
  return Object.fromEntries(Object.entries(from).filter(([key]) => key !== head));
}

const AT = "2026-12-24T12:00:00+00:00";
const SUMMARY = {
  at: AT,
  days: 30,
  bookings: { created: 31, cancelled: 4, ended: 24, noShow: 2 },
  creatorsOn: 3,
  calendars: { connected: 3, stale: 1, broken: 0, brokenLately: 0 },
  mails: { failed: 0, undeliverable: 1, unknown: 1, due: 0, retrying: 0 },
  problems: [{ reference: "LY-4K7QX2", kind: "confirmation", recipient: "visitor", state: "sent", delivery: "undeliverable", at: AT }],
  heartbeats: [{ job: "bookings", lastRunAt: AT, lastOkAt: null }],
};
const ACCOUNT = {
  configured: true,
  enabled: true,
  hidden: false,
  stopped: false,
  timeZone: "Europe/Berlin",
  services: [{ title: "Beratung", active: true }],
  calendars: [{ state: "stale", lastOkAt: null }],
  upcoming: 2,
  requests: 1,
  created30: 4,
};
const MAIL = { id: "m1", kind: "confirmation", recipient: "visitor", state: "sent", delivery: "delivered", dueAt: AT, sentAt: AT, createdAt: AT, resendable: true };
const BOOKING = {
  reference: "LY-4K7QX2",
  status: "confirmed",
  source: "visitor",
  service: "Beratung",
  minutes: 60,
  placeKind: "studio",
  placeLabel: "Atelier",
  startsAt: AT,
  endsAt: AT,
  createdAt: AT,
  creator: { id: "c1", username: "moritz", timeZone: "Europe/Berlin" },
  visitor: { name: "J•••", email: "j•••@e•••" },
  visitorGone: null,
  visitorHears: true,
  events: [{ at: AT, actor: "visitor", action: "created", oldStartsAt: null, newStartsAt: AT }],
  mails: [MAIL],
  resendsLeft: 3,
  cancellable: true,
};
const FOUND = {
  total: 1,
  bookings: [
    {
      reference: "LY-4K7QX2",
      status: "confirmed",
      service: "Beratung",
      startsAt: AT,
      creator: { id: "c1", username: "moritz", timeZone: null },
      visitor: { name: "J•••", email: "j•••@e•••" },
    },
  ],
};
const CONTACT = { name: "Jonas Weber", email: "jonas@example.com", phone: null };

const READERS: [name: string, read: (value: unknown) => unknown, full: Json][] = [
  ["readSummary", readSummary, SUMMARY],
  ["readAccount", readAccount, ACCOUNT],
  ["readBooking", readBooking, BOOKING],
  ["readFound", readFound, FOUND],
  ["readContact", readContact, CONTACT],
];

describe.each(READERS)("%s", (_name, read, full) => {
  it("reads a full answer, and drops what it does not know", () => {
    expect(read(full)).toEqual(full);
    expect(read({ ...full, later: "added" })).toEqual(full);
  });

  it("is null for anything that is no such answer", () => {
    for (const value of [null, undefined, "", 3, [], [full], {}]) expect(read(value)).toBeNull();
  });

  it("is null when a key is missing", () => {
    for (const key of Object.keys(full)) expect(read(change(full, key)), key).toBeNull();
  });

  it("is null when a value has the wrong type", () => {
    // A name, a number, a list, a yes or no: none of them is an object with a "wrong" in it.
    for (const key of Object.keys(full)) expect(read(change(full, key, { wrong: true })), key).toBeNull();
  });
});

describe("one bad entry of a list", () => {
  it("refuses the whole answer, so nothing is quietly missing", () => {
    expect(readSummary({ ...SUMMARY, problems: [...SUMMARY.problems, { reference: 3 }] })).toBeNull();
    expect(readSummary({ ...SUMMARY, heartbeats: [{ job: "bookings" }] })).toBeNull();
    expect(readAccount({ ...ACCOUNT, services: [{ title: "Beratung" }] })).toBeNull();
    expect(readAccount({ ...ACCOUNT, calendars: [{ state: "melting", lastOkAt: null }] })).toBeNull();
    expect(readBooking({ ...BOOKING, mails: [MAIL, { ...MAIL, resendable: "yes" }] })).toBeNull();
    expect(readBooking({ ...BOOKING, events: [{ ...BOOKING.events[0], actor: "nobody" }] })).toBeNull();
    expect(readFound({ total: 2, bookings: [FOUND.bookings[0], null] })).toBeNull();
  });
});

describe("what a reader insists on", () => {
  it("wants the calendars that broke lately, which the rules look at", () => {
    expect(readSummary(change(SUMMARY, "calendars.brokenLately"))).toBeNull();
    for (const key of ["connected", "stale", "broken"]) expect(readSummary(change(SUMMARY, `calendars.${key}`)), key).toBeNull();
  });

  it("wants whole counts", () => {
    for (const wrong of [-1, 1.5, "3", null]) expect(readSummary(change(SUMMARY, "bookings.noShow", wrong)), String(wrong)).toBeNull();
  });

  it("wants to know for certain whether the visitor hears of a cancellation", () => {
    for (const wrong of [null, "true", 1]) expect(readBooking({ ...BOOKING, visitorHears: wrong }), String(wrong)).toBeNull();
  });

  it("does not take a status it cannot say", () => {
    expect(readBooking({ ...BOOKING, status: "paused" })).toBeNull();
    expect(readFound({ total: 1, bookings: [{ ...FOUND.bookings[0], status: "paused" }] })).toBeNull();
  });

  it("wants times that are times", () => {
    expect(readBooking({ ...BOOKING, startsAt: "tomorrow" })).toBeNull();
    expect(readSummary({ ...SUMMARY, at: "now" })).toBeNull();
  });
});

describe("what a reader lets pass", () => {
  it("takes an action and a kind of e-mail it has no word for: the screen says another one", () => {
    expect(readBooking({ ...BOOKING, events: [{ ...BOOKING.events[0], action: "moonwalked" }] })?.events[0]?.action).toBe("moonwalked");
    expect(readBooking({ ...BOOKING, mails: [{ ...MAIL, kind: "postcard" }] })?.mails[0]?.kind).toBe("postcard");
    expect(readSummary({ ...SUMMARY, problems: [{ ...SUMMARY.problems[0], kind: "postcard" }] })?.problems[0]?.kind).toBe("postcard");
  });

  it("takes a withdrawal's e-mail that belongs to no booking", () => {
    const loose = { ...SUMMARY.problems[0], reference: null, kind: "withdrawal" };
    expect(readSummary({ ...SUMMARY, problems: [loose] })?.problems).toEqual([loose]);
  });

  it("takes a place it does not know as no kind of place, and keeps its name", () => {
    expect(readBooking({ ...BOOKING, placeKind: "boat" })).toMatchObject({ placeKind: null, placeLabel: "Atelier" });
  });

  it("takes a booking whose person is gone", () => {
    for (const visitorGone of ["forgotten", "retention"]) {
      expect(readBooking({ ...BOOKING, visitor: null, visitorGone })).toMatchObject({ visitor: null, visitorGone });
    }
    expect(readBooking({ ...BOOKING, visitor: { name: "J•••", email: null } })?.visitor).toEqual({ name: "J•••", email: null });
  });
});

describe("mayResend", () => {
  const mail = (patch: Partial<TeamMail> = {}): TeamMail => ({ ...(MAIL as TeamMail), ...patch });

  it("offers a failed one, a bounced one and one that went out", () => {
    for (const patch of [{ state: "failed", delivery: null }, { delivery: "undeliverable" }, { delivery: "delivered" }, { state: "expired", delivery: null }] satisfies Partial<TeamMail>[]) {
      const one = mail(patch);
      expect(mayResend(one, [one]), JSON.stringify(patch)).toBe(true);
    }
  });

  it("does not offer what the database would not take", () => {
    const one = mail({ resendable: false });
    expect(mayResend(one, [one])).toBe(false);
  });

  it("does not offer one that waits or was replaced", () => {
    for (const state of ["queued", "superseded"] as const) {
      const one = mail({ state, delivery: null });
      expect(mayResend(one, [one]), state).toBe(false);
    }
  });

  it("offers only the newest of its kind", () => {
    const older = mail({ id: "m1", kind: "updated", createdAt: "2026-12-20T10:00:00Z" });
    const newer = mail({ id: "m2", kind: "updated", createdAt: "2026-12-21T10:00:00Z" });
    expect(mayResend(older, [older, newer])).toBe(false);
    expect(mayResend(newer, [older, newer])).toBe(true);
    // Written in the same moment: the database's order decides.
    const twin = mail({ id: "m3", kind: "updated", createdAt: "2026-12-21T10:00:00Z" });
    expect(mayResend(newer, [older, newer, twin])).toBe(false);
    expect(mayResend(twin, [older, newer, twin])).toBe(true);
  });

  it("does not count another kind, or the creator's copy, as a newer one", () => {
    const one = mail({ createdAt: "2026-12-20T10:00:00Z" });
    const other = mail({ id: "m2", kind: "updated", createdAt: "2026-12-21T10:00:00Z" });
    const owners = mail({ id: "m3", recipient: "owner", resendable: false, createdAt: "2026-12-21T10:00:00Z" });
    expect(mayResend(one, [one, other, owners])).toBe(true);
  });

  it("never offers the creator's own e-mail", () => {
    const one = mail({ kind: "owner_new", recipient: "owner" });
    expect(mayResend(one, [one])).toBe(false);
  });
});

describe("intakeOf", () => {
  it("says on or off only of a page nobody stopped", () => {
    expect(intakeOf({ hidden: false, stopped: false, enabled: true })).toBe("on");
    expect(intakeOf({ hidden: false, stopped: false, enabled: false })).toBe("off");
  });

  it("says what the team did before what the creator chose: a suspended account takes no bookings", () => {
    for (const enabled of [true, false]) {
      expect(intakeOf({ hidden: false, stopped: true, enabled })).toBe("stopped");
      // The database counts hidden bookings as stopped too; the word names which it was.
      expect(intakeOf({ hidden: true, stopped: true, enabled })).toBe("hidden");
    }
  });
});

describe("cancelText", () => {
  it("says who hears of it", () => {
    expect(cancelText({ status: "confirmed", visitorHears: true })).toBe("askMail");
    expect(cancelText({ status: "requested", visitorHears: true })).toBe("askMail");
    expect(cancelText({ status: "confirmed", visitorHears: false })).toBe("askNoMail");
  });

  it("tells a hold apart: its code was e-mailed, and still no cancellation goes out", () => {
    expect(cancelText({ status: "pending_code", visitorHears: true })).toBe("askHold");
    expect(cancelText({ status: "pending_code", visitorHears: false })).toBe("askHold");
  });
});

it("offers the four reasons of the contract", () => {
  expect(REASONS).toEqual(["visitor_asked", "creator_asked", "abuse", "legal"]);
});
