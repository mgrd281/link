import { describe, expect, it } from "vitest";

import { createDemoClient, startEmptyDemo } from "./demo-client";
import { BookingsError } from "./types";

/** A Storage in memory, as the browser's localStorage behaves for one account. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => items.delete(key),
    setItem: (key, value) => items.set(key, value),
  };
}

describe("the demo's start (plan B6 item 7)", () => {
  it("gives an account its sample on the first read", async () => {
    const storage = memoryStorage();
    const client = createDemoClient({ account: "a", locale: "de", storage });
    expect((await client.offer()).services.length).toBeGreaterThan(0);
  });

  it("replaces the sample a preview read into being when the welcome flow chose Linkyo's bookings", async () => {
    const storage = memoryStorage();
    const client = createDemoClient({ account: "a", locale: "de", storage });
    await client.state();
    startEmptyDemo("a", "de", storage);
    const offer = await client.offer();
    expect(offer.services).toEqual([]);
    expect(offer.places).toEqual([]);
    expect((await client.state()).settings.enabled).toBe(false);
  });
});

const MINUTE = 60_000;
/** Monday 10 May 2027, 09:20 in Berlin. */
const PINNED = Date.parse("2027-05-10T07:20:00.000Z");

/** The demo with a clock a test moves. */
function pinned(storage: Storage = memoryStorage()) {
  const time = { now: PINNED };
  const client = createDemoClient({ account: "a", locale: "de", storage, clock: () => time.now });
  return { client, storage, time };
}

const refusal = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  return error instanceof BookingsError ? `${error.code}:${error.detail ?? ""}` : error;
};

describe("the demo's calendars (plan B7, D.1)", () => {
  it("adds a calendar with the label and the host the database would give it, and never keeps the address", async () => {
    const { client, storage } = pinned();
    const added = await client.addCalendar("  WEBCAL://Calendar.Google.com/calendar/ical/secret-1/basic.ics ", null);
    expect(added).toEqual({ id: added.id, label: "Google", host: "calendar.google.com" });
    expect(await client.calendars()).toEqual([
      { id: added.id, label: "Google", host: "calendar.google.com", state: "new", stale: false, lastReadAt: null, lastOkAt: null, lastError: null, events: null, createdAt: new Date(PINNED).toISOString() },
    ]);
    expect((await client.addCalendar("https://outlook.office365.com/owa/calendar/x/reachcalendar.ics", "  ")).label).toBe("Outlook");
    expect((await client.addCalendar("https://p12-caldav.icloud.com/published/2/x", " Mein \n  Kalender ")).label).toBe("Mein Kalender");
    expect(JSON.stringify(storage.getItem("linkyo.demoBookings.a"))).not.toMatch(/secret-1|reachcalendar|published/);
  });

  it("names a calendar on another host by its host, cut to 40 characters", async () => {
    const { client } = pinned();
    const host = `${"kalender".repeat(6)}.example.org`;
    expect(await client.addCalendar(`https://${host}/x.ics`, null)).toMatchObject({ label: host.slice(0, 40), host });
    expect((await client.addCalendar("https://mycalendar.icloud.com.example.org/x.ics", null)).label).toBe("mycalendar.icloud.com.example.org");
  });

  it("refuses what the database refuses", async () => {
    const { client } = pinned();
    for (const url of ["", "http://example.org/x.ics", "ftp://example.org/x", "https://", "https://localhost/x.ics", "https://127.0.0.1/x.ics", "https://user@example.org/x", "https://example.org:8443/x", "https://exa mple.org/x", "https://[::1]/x", "https://example.org?x=1", `https://example.org/${"a".repeat(2048)}`])
      expect(await refusal(client.addCalendar(url, null)), url.slice(0, 40)).toBe("invalid:url");
    expect(await refusal(client.addCalendar("https://example.org/x.ics", "a".repeat(41)))).toBe("invalid:label");
    expect(await client.calendars()).toEqual([]);
  });

  it("refuses the same address twice, a fourth calendar, and an eleventh add within a day", async () => {
    const { client, time } = pinned();
    const first = await client.addCalendar("https://one.example.org/x.ics", null);
    expect(await refusal(client.addCalendar("webcal://ONE.example.org/x.ics", "Anders"))).toBe("conflict:duplicate");
    await client.addCalendar("https://two.example.org/x.ics", null);
    await client.addCalendar("https://three.example.org/x.ics", null);
    expect(await refusal(client.addCalendar("https://four.example.org/x.ics", null))).toBe("limit:calendars");
    let last = first.id;
    for (let index = 0; index < 7; index++) {
      await client.removeCalendar(last);
      last = (await client.addCalendar(`https://more.example.org/${String(index)}.ics`, null)).id;
    }
    await client.removeCalendar(last);
    expect(await refusal(client.addCalendar("https://eleven.example.org/x.ics", null))).toBe("limit:calendar_adds");
    time.now += 24 * 60 * MINUTE;
    expect((await client.addCalendar("https://eleven.example.org/x.ics", null)).host).toBe("eleven.example.org");
  });

  it("bumps the settings' revision with an add, a removal and an end of the feed, as the database does", async () => {
    const { client } = pinned();
    const revision = async () => (await client.state()).settings.revision;
    const start = await revision();
    const { id } = await client.addCalendar("https://example.org/x.ics", null);
    expect(await revision()).toBe(start + 1);
    await client.removeCalendar(id);
    expect(await revision()).toBe(start + 2);
    expect(await refusal(client.removeCalendar(id))).toBe("notFound:");
    await client.rotateFeed();
    await client.stopFeed();
    expect(await revision()).toBe(start + 4);
  });

  it("reads a calendar: 12 busy times, and a second read within a minute is too soon", async () => {
    const { client, time } = pinned();
    const { id } = await client.addCalendar("https://example.org/x.ics", null);
    expect(await client.readCalendar(id)).toBe("read");
    expect((await client.calendars())[0]).toMatchObject({ state: "ok", stale: false, events: 12, lastError: null, lastReadAt: new Date(PINNED).toISOString(), lastOkAt: new Date(PINNED).toISOString() });
    time.now += 59_000;
    expect(await client.readCalendar(id)).toBe("tooSoon");
    time.now += 1000;
    expect(await client.readCalendar(id)).toBe("read");
    expect(await refusal(client.readCalendar("nope"))).toBe("notFound:");
  });

  it("keeps a calendar fresh as the job does, and lets one whose host contains 'fail' go stale after 30 minutes", async () => {
    const { client, time } = pinned();
    const good = await client.addCalendar("https://example.org/x.ics", null);
    const bad = await client.addCalendar("https://fail.example.org/x.ics", null);
    await client.readCalendar(good.id);
    await client.readCalendar(bad.id);
    expect((await client.calendars()).map((entry) => entry.stale)).toEqual([false, false]);
    time.now += 31 * MINUTE;
    const [fresh, stale] = await client.calendars();
    expect(fresh).toMatchObject({ state: "ok", stale: false, lastError: null });
    expect(Date.parse(fresh?.lastOkAt ?? "")).toBeGreaterThan(PINNED);
    expect(stale).toMatchObject({ state: "stale", stale: true, lastError: "timeout", lastOkAt: new Date(PINNED).toISOString(), events: 12 });
  });

  it("reads no calendar by itself while bookings are off, as the job does not (D-14), and catches up once they are on", async () => {
    const { client, time } = pinned();
    const { id } = await client.addCalendar("https://example.org/x.ics", null);
    await client.readCalendar(id);
    const { settings } = await client.state();
    const revision = await client.saveSettings({ enabled: false }, settings.revision);
    time.now += 45 * MINUTE;
    expect((await client.calendars())[0]).toMatchObject({ state: "ok", stale: true, lastOkAt: new Date(PINNED).toISOString() });
    // The owner's own read still works.
    expect(await client.readCalendar(id)).toBe("read");
    expect((await client.calendars())[0]).toMatchObject({ stale: false });
    time.now += 45 * MINUTE;
    await client.saveSettings({ enabled: true }, revision);
    expect((await client.calendars())[0]).toMatchObject({ state: "ok", stale: false });
  });

  it("has two busy times in the current week once a calendar was read, one of them all day", async () => {
    const { client } = pinned();
    const [from, to] = ["2027-05-09T22:00:00.000Z", "2027-05-16T22:00:00.000Z"];
    expect(await client.busy(from, to)).toEqual([]);
    const { id } = await client.addCalendar("https://example.org/x.ics", null);
    expect(await client.busy(from, to)).toEqual([]);
    await client.readCalendar(id);
    const spans = await client.busy(from, to);
    expect(spans).toHaveLength(2);
    expect(spans.map((span) => span.allDay).sort()).toEqual([false, true]);
    for (const span of spans) expect(span.start >= from && span.end <= to && span.start < span.end, JSON.stringify(span)).toBe(true);
    // A week that starts on Saturday (Arabic) holds two as well, and a removed calendar's times go with it.
    expect(await client.busy("2027-05-07T22:00:00.000Z", "2027-05-14T22:00:00.000Z")).toHaveLength(2);
    await client.removeCalendar(id);
    expect(await client.busy(from, to)).toEqual([]);
  });

  it("warns the owner about a busy time, as the database does, and never flags the booking for it", async () => {
    const { client } = pinned();
    const { id } = await client.addCalendar("https://example.org/x.ics", null);
    await client.readCalendar(id);
    const busy = (await client.busy("2027-05-09T22:00:00.000Z", "2027-05-16T22:00:00.000Z")).find((span) => !span.allDay);
    const option = (await client.offer()).services[0]?.options[0]?.id ?? "";
    const input = { key: "k", optionId: option, startsAt: busy?.start ?? "", name: "Ada" };
    const asked = await client.add({ ...input, override: false });
    expect(asked).toMatchObject({ saved: false, warnings: ["busy"] });
    const saved = await client.add({ ...input, override: true });
    expect(saved).toMatchObject({ saved: true, warnings: ["busy"] });
    expect((await client.detail(saved.saved ? saved.id : ""))?.flagged).toBe(false);
  });

  it("leaves all-day times out of the owner's rules while they do not count, and closes everything for a stale calendar if chosen", async () => {
    const { client, time } = pinned();
    const { id } = await client.addCalendar("https://fail.example.org/x.ics", null);
    await client.readCalendar(id);
    const booking = (await client.list({ filter: "upcoming" })).items[0]?.id ?? "";
    const rows = async () => client.times(booking, "2027-05-10", "2027-05-16");
    expect((await rows())?.busy).toHaveLength(2);
    await client.saveSettings({ busyAllDay: false }, (await client.state()).settings.revision);
    expect((await rows())?.busy).toHaveLength(1);
    expect((await rows())?.busyClosed).toBe(false);
    time.now += 31 * MINUTE;
    expect((await rows())?.busyClosed).toBe(false);
    await client.saveSettings({ busyStale: "closed" }, (await client.state()).settings.revision);
    expect((await rows())?.busyClosed).toBe(true);
  });

  it("closes nothing for a calendar's age while bookings are off: nothing reads it then, and only the owner sets a time", async () => {
    const { client, time } = pinned();
    const { id } = await client.addCalendar("https://example.org/x.ics", null);
    await client.readCalendar(id);
    await client.saveSettings({ enabled: false, busyStale: "closed" }, (await client.state()).settings.revision);
    time.now += 31 * MINUTE;
    const booking = (await client.list({ filter: "upcoming" })).items[0]?.id ?? "";
    const rows = await client.times(booking, "2027-05-10", "2027-05-16");
    expect(rows?.busyClosed).toBe(false);
    // The busy times of the last copy still count.
    expect(rows?.busy).toHaveLength(2);
    const optionId = (await client.offer()).services[0]?.options[0]?.id ?? "";
    const asked = await client.add({ key: "k", optionId, startsAt: "2027-05-12T10:00:00.000Z", name: "Ada", override: false });
    expect(asked.warnings).not.toContain("busy");
  });

  it("makes a feed address of 64 hexadecimal characters, remembers only since when, and ends it", async () => {
    const { client, storage } = pinned();
    expect((await client.state()).settings).toMatchObject({ feed: false, feedSince: null });
    const token = await client.rotateFeed();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await client.rotateFeed()).not.toBe(token);
    expect((await client.state()).settings).toMatchObject({ feed: true, feedSince: new Date(PINNED).toISOString() });
    expect(storage.getItem("linkyo.demoBookings.a")).not.toContain(token);
    await client.stopFeed();
    expect((await client.state()).settings).toMatchObject({ feed: false, feedSince: null });
  });

  it("reads a sample stored before the calendars existed", async () => {
    const { client, storage } = pinned();
    await client.state();
    const old = JSON.parse(storage.getItem("linkyo.demoBookings.a") ?? "{}") as { settings: Record<string, unknown>; calendars?: unknown; calendarAdds?: unknown };
    delete old.calendars;
    delete old.calendarAdds;
    delete old.settings.busyAllDay;
    delete old.settings.feedSince;
    storage.setItem("linkyo.demoBookings.a", JSON.stringify(old));
    expect(await client.calendars()).toEqual([]);
    expect((await client.state()).settings).toMatchObject({ busyAllDay: true, feedSince: null });
    expect((await client.addCalendar("https://example.org/x.ics", null)).host).toBe("example.org");
  });
});

describe("the demo's bookings of a period (Stats), counted as my_booking_stats counts them", () => {
  const day = (offset: number) => new Date(PINNED + offset * 24 * 60 * MINUTE).toISOString().slice(0, 10);
  const total = (days: readonly { booked: number; confirmed: number; cancelled: number; declined: number }[]) =>
    days.reduce((sum, entry) => ({ booked: sum.booked + entry.booked, confirmed: sum.confirmed + entry.confirmed, cancelled: sum.cancelled + entry.cancelled, declined: sum.declined + entry.declined }), { booked: 0, confirmed: 0, cancelled: 0, declined: 0 });

  it("counts the visitors' seven bookings by the day they were made, and never the creator's own entry", async () => {
    const { client } = pinned();
    const days = await client.stats(day(-29), day(0));
    // Four confirmed ones and one that was confirmed before its visitor cancelled it; two requests still wait.
    expect(total(days)).toEqual({ booked: 7, confirmed: 5, cancelled: 1, declined: 0 });
    expect(days.map((entry) => entry.day)).toEqual([...new Set(days.map((entry) => entry.day))].sort());
    expect(days.every((entry) => entry.day >= day(-29) && entry.day <= day(0))).toBe(true);
    const made = (await client.span("2027-01-01", "2028-01-01")).find((row) => row.status === "cancelled_visitor")?.createdAt.slice(0, 10);
    expect(days.find((entry) => entry.day === made)).toMatchObject({ booked: 1, confirmed: 1, cancelled: 1 });
  });

  it("leaves out a request that lapsed, keeps one that was declined, and counts an accepted one as confirmed for good", async () => {
    const { client, time } = pinned();
    const range = [day(-29), day(0)] as const;
    const before = total(await client.stats(...range));
    const [first, second] = (await client.list({ filter: "requests" })).items;
    // The one that lapses in ten minutes is gone after them; nobody ever confirmed it.
    time.now = PINNED + 11 * MINUTE;
    expect(total(await client.stats(...range))).toEqual({ ...before, booked: before.booked - 1 });
    const open = [first, second].find((row) => row?.expiresAt && Date.parse(row.expiresAt) > time.now);
    await client.decide(open?.id ?? "", true, null);
    expect(total(await client.stats(...range))).toMatchObject({ confirmed: before.confirmed + 1, cancelled: before.cancelled });
    await client.cancel(open?.id ?? "", null);
    expect(total(await client.stats(...range))).toMatchObject({ confirmed: before.confirmed + 1, cancelled: before.cancelled + 1 });
  });

  it("counts a declined request as declined, and an owner's cancelled request as never confirmed", async () => {
    const { client } = pinned();
    const range = [day(-29), day(0)] as const;
    const before = total(await client.stats(...range));
    const requests = (await client.list({ filter: "requests" })).items;
    await client.decide(requests[0]?.id ?? "", false, null);
    await client.cancel(requests[1]?.id ?? "", null);
    expect(total(await client.stats(...range))).toEqual({ booked: before.booked, confirmed: before.confirmed, cancelled: before.cancelled + 1, declined: 1 });
  });

  it("counts by the day in the settings' zone, and has a row for a day with only the creator's own entry", async () => {
    const { client, time } = pinned();
    const { settings } = await client.state();
    // Two days after the sample was made, half past midnight in Berlin: still the day before in New York.
    time.now = Date.parse("2027-05-11T22:30:00.000Z");
    const option = (await client.offer()).services[1]?.options[0]?.id ?? "";
    await client.add({ optionId: option, startsAt: "2027-05-20T08:00:00.000Z", name: "Eigener", override: true, key: "k" });
    const none = { booked: 0, confirmed: 0, cancelled: 0, declined: 0 };
    expect(await client.stats("2027-05-11", "2027-05-13")).toEqual([{ day: "2027-05-12", ...none }]);
    await client.saveSettings({ timeZone: "America/New_York" }, settings.revision);
    expect(await client.stats("2027-05-11", "2027-05-13")).toEqual([{ day: "2027-05-11", ...none }]);
  });

  it("takes both ends in, and refuses what the database refuses", async () => {
    const { client } = pinned();
    const made = (await client.stats("2027-01-01", "2027-05-12"))[0]?.day ?? "";
    expect((await client.stats(made, made)).map((entry) => entry.day)).toEqual([made]);
    expect(await refusal(client.stats("2027-05-12", "2027-05-11"))).toBe("invalid:");
    expect(await refusal(client.stats("2026-05-11", "2027-05-12"))).toBe("invalid:");
    expect(await client.stats("2026-05-12", "2027-05-12")).not.toEqual([]);
  });
});

describe("what the demo keeps for the data export (ADR 0110 §17)", () => {
  it("the contract's acceptance with its first time and the legal notice, and when the health question was answered", async () => {
    const storage = memoryStorage();
    startEmptyDemo("a", "de", storage);
    const time = { now: PINNED };
    const site: { legalMissing: boolean; paused: boolean; notice: { name: string; address: string; phone: string; email: string } } = { legalMissing: true, paused: false, notice: { name: " ", address: "", phone: "", email: "" } };
    const client = createDemoClient({ account: "a", locale: "de", storage, clock: () => time.now, site: () => site });
    expect(await client.kept()).toEqual({ settings: true, healthAnsweredAt: null, acceptances: [] });
    const newest = (await client.state()).dpa.newest ?? "";
    await client.acceptDpa(newest);
    time.now += MINUTE;
    await client.acceptDpa(newest);
    await client.answerHealth("no");
    expect(await client.kept()).toEqual({ settings: true, healthAnsweredAt: new Date(PINNED + MINUTE).toISOString(), acceptances: [{ version: newest, acceptedAt: new Date(PINNED).toISOString(), name: null, address: null }] });
    // Completed later, on whatever screen: the acceptance has it, as in the database (booking_dpa_name).
    site.notice = { name: " Mila Aurel ", address: "Weg 1, 10115 Berlin", phone: "", email: "" };
    expect((await client.kept()).acceptances).toMatchObject([{ name: "Mila Aurel", address: "Weg 1, 10115 Berlin" }]);
  });
});

describe("the demo without the contract and the health answer (ADR 0110 §17)", () => {
  const entry = { startsAt: "2027-05-20T08:00:00.000Z", name: "Eigener", override: true };

  it("refuses an own entry and a calendar, the contract first, and takes both once the two are given", async () => {
    const { client, storage } = pinned();
    startEmptyDemo("a", "de", storage);
    const add = () => refusal(client.add({ ...entry, optionId: "none", key: "k" }));
    const calendar = () => refusal(client.addCalendar("not an address", null));
    // Before anything else is looked at: neither the option nor the address exists here.
    expect([await add(), await calendar()]).toEqual(["agreement:dpa", "agreement:dpa"]);
    await client.acceptDpa((await client.state()).dpa.newest ?? "");
    expect([await add(), await calendar()]).toEqual(["agreement:health", "agreement:health"]);
    await client.answerHealth("yes");
    expect([await add(), await calendar()]).toEqual(["agreement:health", "agreement:health"]);
    await client.answerHealth("no");
    expect([await add(), await calendar()]).toEqual(["option:", "invalid:url"]);
  });

  it("still moves, cancels and deletes what is there, and removes a calendar", async () => {
    const { client, time } = pinned();
    const { id: calendar } = await client.addCalendar("https://calendar.google.com/x.ics", null);
    const option = (await client.offer()).services[1]?.options[0]?.id ?? "";
    const added = await client.add({ ...entry, optionId: option, key: "k" });
    const id = added.saved ? added.id : "";
    await client.answerHealth("yes");
    expect(await refusal(client.add({ ...entry, optionId: option, key: "k2" }))).toBe("agreement:health");
    expect(await client.move({ booking: id, startsAt: "2027-05-21T08:00:00.000Z", optionId: option, override: true, key: "k3" })).toMatchObject({ saved: true });
    await client.cancel(id, null);
    expect(await client.forget(id, false)).toBe(1);
    time.now += MINUTE;
    expect(await client.readCalendar(calendar)).toBe("read");
    await client.removeCalendar(calendar);
    expect(await client.calendars()).toEqual([]);
  });
});

describe("the demo's deleted details and its export (Art. 15 to 17)", () => {
  it("deletes the proofs of the e-mails with the details, and Statistik counts as before", async () => {
    const { client } = pinned();
    const range = ["2027-01-01", "2027-05-10"] as const;
    const before = await client.stats(...range);
    // Booked and confirmed at once, then cancelled by its visitor: only its e-mail says that it was confirmed.
    const row = (await client.span("2027-01-01", "2028-01-01")).find((booking) => booking.status === "cancelled_visitor");
    const id = row?.id ?? "";
    expect((await client.detail(id))?.mails).toHaveLength(1);
    await client.forget(id, true);
    const detail = await client.detail(id);
    expect(detail).toMatchObject({ visitorName: null, visitorEmail: null, visitorTimeZone: null, mailed: false, mails: [] });
    expect(detail?.events.at(-1)?.action).toBe("forgotten");
    // The marker behind it is the demo's own business.
    expect(detail).not.toHaveProperty("wasConfirmed");
    expect(await client.stats(...range)).toEqual(before);
  });

  it("exports the language, the zone, the history and the e-mails", async () => {
    const { client } = pinned();
    const rows = await client.exportRows();
    expect(rows).toHaveLength(8);
    const abroad = rows.find((row) => row.visitorTimeZone === "Asia/Dubai");
    expect(abroad?.visitorLocale).toBe("de");
    expect(abroad?.events.map((event) => event.action)).toEqual(["created"]);
    expect(abroad?.mails.map((mail) => mail.kind)).toEqual(["confirmation"]);
    // Entered by the creator without an address: a history, and no e-mail.
    expect(rows.find((row) => row.source === "owner")).toMatchObject({ mails: [], events: [{ actor: "owner", action: "created" }] });
  });
});

describe("the demo's right to withdraw (ADR 0143)", () => {
  const TRADER = { name: "Mila Aurel", address: "Weg 1, 10115 Berlin", phone: "+49 30 1234567", email: "mila@example.com" };
  const withNotice = (notice: Partial<typeof TRADER>, legalMissing = false) => createDemoClient({ account: "a", locale: "de", storage: memoryStorage(), clock: () => PINNED, site: () => ({ legalMissing, paused: false, notice: { ...TRADER, ...notice } }) });
  const booked = async (client: ReturnType<typeof pinned>["client"], name: string) => {
    const row = (await client.exportRows()).find((entry) => entry.visitorName === name);
    const { items } = await client.list({ filter: "upcoming", search: row?.reference ?? "", cursor: null });
    return (await client.detail(items[0]?.id ?? "")) ?? expect.fail(name);
  };

  it("has one declaration that cancelled its appointment and one that names none for sure, each with the last day to pay back", async () => {
    const { client } = pinned();
    const [sure, unsure, ...rest] = await client.withdrawals();
    expect(rest).toEqual([]);
    expect(sure).toMatchObject({ name: "Yusuf Kaya", sure: true, outcome: "cancelled", right: "standard", receivedAt: "2027-05-07T03:00:00.000Z", refundBy: "2027-05-21", doneAt: null });
    expect(unsure).toMatchObject({ sure: false, outcome: "unmatched", bookingId: null, right: null, refundBy: "2027-05-24" });
    const booking = await client.detail(sure?.bookingId ?? "");
    expect(booking).toMatchObject({ status: "cancelled_visitor", reference: sure?.reference, agreement: { withdrawnAt: sure?.receivedAt } });
    expect(booking?.events.map((event) => event.action)).toEqual(["created", "cancelled", "withdrawn"]);
    // As in the database: the e-mails of a withdrawal belong to no booking.
    expect(booking?.mails.map((mail) => mail.kind)).toEqual(["confirmation"]);
  });

  it("puts one that is done behind the open ones, and takes it back", async () => {
    const { client } = pinned();
    const [sure, unsure] = await client.withdrawals();
    await client.withdrawalDone(sure?.id ?? "", true);
    expect((await client.withdrawals()).map((entry) => [entry.id, entry.doneAt])).toEqual([[unsure?.id, null], [sure?.id, new Date(PINNED).toISOString()]]);
    await client.withdrawalDone(sure?.id ?? "", false);
    expect((await client.withdrawals())[0]).toMatchObject({ id: sure?.id, doneAt: null });
    expect(await refusal(client.withdrawalDone("nope", true))).toBe("notFound:");
  });

  it("agrees something only for a visitor's paid booking, and ends the period on a working day", async () => {
    const { client } = pinned();
    const agreements = await client.agreements();
    expect(agreements).toHaveLength(6);
    expect(agreements.every((entry) => entry.priceCents > 0 && entry.earlyText?.includes("Mila Aurel"))).toBe(true);
    // Booked on 2 May: 16 May is Whit Sunday and 17 May Whit Monday, so the last day is the 18th.
    expect(agreements.find((entry) => entry.visitorName === "Yusuf Kaya")?.withdrawUntil).toBe("2027-05-18T22:00:00.000Z");
    expect((await booked(client, "Sara Haddad")).agreement).toBeNull();
    expect((await booked(client, "Tom Becker")).agreement).toBeNull();
  });

  it("starts the period with the yes to a request, and moves an agreed booking only in time", async () => {
    const { client } = pinned();
    const request = await booked(client, "Jonas Meier");
    expect(request.agreement).toMatchObject({ contractAt: null, withdrawUntil: null });
    await client.decide(request.id, true, null);
    // 14 days on from 10 May: Monday 24 May.
    expect((await client.detail(request.id))?.agreement).toMatchObject({ contractAt: new Date(PINNED).toISOString(), withdrawUntil: "2027-05-24T22:00:00.000Z" });
    const consultation = await booked(client, "Lea Brandt");
    const { services } = await client.offer();
    const video = services[1]?.options[1]?.id ?? "";
    const move = (optionId: string) => client.move({ booking: consultation.id, startsAt: "2027-05-18T08:00:00.000Z", optionId, key: "k", override: true });
    expect(await refusal(move(services[0]?.options[0]?.id ?? ""))).toBe("agreed:");
    expect(await move(video)).toMatchObject({ saved: true });
    expect(await client.detail(consultation.id)).toMatchObject({ priceCents: 9000, agreement: { priceCents: 9000, startsAt: "2027-05-18T08:00:00.000Z" } });
  });

  it("takes only a fixed price or none, and keeps the choice", async () => {
    const { client } = pinned();
    const { services } = await client.offer();
    const { revision } = (await client.state()).settings;
    const priced = (priceMode: "from" | "on_request") => services.map((service, index) => (index === 1 ? { ...service, options: service.options.map((option) => ({ ...option, priceMode })) } : service));
    expect(await refusal(client.saveServices(priced("from"), revision))).toBe("invalid:price");
    expect(await refusal(client.saveServices(priced("on_request"), revision))).toBe("invalid:price");
    await client.saveServices(services.map((service, index) => ({ ...service, withdrawal: index === 2 ? ("urgent" as const) : service.withdrawal })), revision);
    expect((await client.offer()).services.map((service) => service.withdrawal)).toEqual(["standard", "standard", "urgent"]);
  });

  it("opens paid services only with a telephone number in the legal notice and the words on how to pay", async () => {
    expect((await withNotice({}).state()).paid).toEqual({ open: true, reason: null });
    const client = withNotice({ phone: "12 34 5" });
    // The free first call can still be booked.
    expect(await client.state()).toMatchObject({ open: true, reasons: [], paid: { open: false, reason: "phone" } });
    const { settings } = await client.state();
    await client.saveSettings({ paymentNote: " " }, settings.revision);
    const { services } = await client.offer();
    await client.saveServices(services.slice(1), settings.revision + 1);
    expect(await client.state()).toMatchObject({ open: false, reasons: ["phone", "payment"], paid: { open: false, reason: "phone" } });
    // While the rest of the notice is missing that comes first.
    expect(await withNotice({ phone: "" }, true).state()).toMatchObject({ reasons: ["legal"], paid: { open: false, reason: null } });
  });

  it("reads a sample stored before the right to withdraw existed", async () => {
    const storage = memoryStorage();
    await pinned(storage).client.state();
    const stored = JSON.parse(storage.getItem("linkyo.demoBookings.a") ?? "{}") as Record<string, unknown> & { services: { withdrawal?: string; options: { priceMode: string }[] }[] };
    delete stored.agreements;
    delete stored.withdrawals;
    for (const service of stored.services) delete service.withdrawal;
    for (const option of stored.services[2]?.options ?? []) option.priceMode = "from";
    storage.setItem("linkyo.demoBookings.a", JSON.stringify(stored));
    const { client } = pinned(storage);
    expect(await client.withdrawals()).toEqual([]);
    expect(await client.agreements()).toEqual([]);
    expect((await client.offer()).services.map((service) => [service.withdrawal, service.options[0]?.priceMode])).toEqual([["standard", "free"], ["standard", "fixed"], ["standard", "fixed"]]);
  });
});
