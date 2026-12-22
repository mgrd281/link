import { describe, expect, it } from "vitest";

import { parseCalendar, unescapeText, type IcsComponent } from "@/lib/ics";

import { buildFeed, feedWords, readFeed, type FeedData, type FeedLocale } from "./feed";

/**
 * The calendar feed's file (ADR 0110 §13, §25; plan B7 item 1): what a subscriber's calendar gets, and above all what
 * it never gets. The rows are shaped as `booking_feed()` answers them.
 */

const ID = "8f14e45f-ceea-467a-9575-0b3c0c3a2f6e";
/** What the booking behind the row holds and SQL never selects: none of it may turn up in the file. */
const PRIVATE = {
  email: "lena@example.com",
  phone: "+49 170 1234567",
  address: "Lange Reihe 5",
  note: "Bitte klingeln",
  reference: "LY-7K2M9Q",
  manage: "https://linkyo.app/de/termin#t=abc.def",
};

const row = (over: Record<string, unknown> = {}) => ({
  id: ID,
  sequence: 2,
  status: "confirmed",
  start: "2027-03-10T09:00:00+00:00",
  end: "2027-03-10T10:00:00+00:00",
  updatedAt: "2027-03-01T08:15:30.123456+00:00",
  service: "Massage 60",
  firstName: "Lena",
  ...over,
});
const answer = (over: Record<string, unknown> = {}, events: unknown[] = [row()]) => ({
  locale: "de",
  timeZone: "Europe/Berlin",
  names: true,
  events,
  ...over,
});

function read(value: unknown): FeedData {
  const data = readFeed(value);
  if (data === null) throw new Error("no feed");
  return data;
}
const feed = async (over: Record<string, unknown> = {}, events?: unknown[]) => {
  const data = read(answer(over, events));
  return buildFeed(data, await feedWords(data.locale));
};
const events = (text: string) =>
  parseCalendar(text).components.filter((component) => component.name === "VEVENT");
const value = (component: IcsComponent | undefined, name: string) =>
  component?.properties.find((property) => property.name === name)?.value;
const summary = (text: string) => unescapeText(value(events(text)[0], "SUMMARY") ?? "");

describe("the feed builder", () => {
  it("never adds a manage link, e-mail, phone or address", async () => {
    // Even a row that carried them (SQL never selects them) would not bring them into the file.
    for (const names of [true, false]) {
      const text = await feed({ names }, [
        row({ ...PRIVATE, service: names ? "Massage 60" : null, firstName: names ? "Lena" : null }),
      ]);
      expect(text).not.toMatch(
        /mailto:|@|ATTENDEE|ORGANIZER|LOCATION|DESCRIPTION|URL:|VALARM|\/termin|#t=|https?:/i,
      );
      for (const secret of Object.values(PRIVATE)) expect(text, secret).not.toContain(secret);
    }
  });

  it("names the event by its kind alone while names are off, in the creator's language", async () => {
    const words: Record<FeedLocale, [string, string]> = {
      de: ["Buchung", "Linkyo-Buchungen"],
      en: ["Booking", "Linkyo bookings"],
      ar: ["حجز", "حجوزات Linkyo"],
    };
    for (const [locale, [event, title]] of Object.entries(words)) {
      const text = await feed({ locale, names: false }, [row({ service: null, firstName: null })]);
      expect(text).toContain(`\r\nSUMMARY:${event}\r\n`);
      expect(unescapeText(value(parseCalendar(text), "X-WR-CALNAME") ?? "")).toBe(title);
    }
    // A name in the row changes nothing while the switch is off.
    expect(await feed({ names: false })).toContain("\r\nSUMMARY:Buchung\r\n");
  });

  it("shows the service and the first name once names are on, the service alone without a name", async () => {
    expect(await feed()).toContain("\r\nSUMMARY:Massage 60 · Lena\r\n");
    expect(await feed({}, [row({ firstName: null })])).toContain("\r\nSUMMARY:Massage 60\r\n");
    expect(summary(await feed({}, [row({ service: "Beratung; 60 Min., Studio" })]))).toBe(
      "Beratung; 60 Min., Studio · Lena",
    );
    expect(summary(await feed({}, [row({ service: null })]))).toBe("Buchung");
  });

  it("shows the first word only, whatever white space follows it: an owner may paste a name", async () => {
    for (const space of [" ", "\u00a0", "\u202f", "\t", "\u2003 "]) {
      const text = await feed({}, [row({ firstName: `Lena${space}Muster` })]);
      expect(summary(text), JSON.stringify(space)).toBe("Massage 60 · Lena");
      expect(text).not.toContain("Muster");
    }
    expect(summary(await feed({}, [row({ firstName: "\u00a0Lena" })]))).toBe("Massage 60 · Lena");
  });

  it("leaves out a first name that is an address or a phone number: a visitor may have typed one as their name", async () => {
    for (const firstName of [
      "lena@example.com",
      "www.phish.example",
      "https://phish.example/x",
      "+49170/1234567",
      "0170-1234567",
    ]) {
      expect(await feed({}, [row({ firstName })]), firstName).toContain("\r\nSUMMARY:Massage 60\r\n");
    }
    expect(summary(await feed({}, [row({ firstName: "لينا" })]))).toBe("Massage 60 · لينا");
  });

  it("carries the bare id, the change's stamp and sequence and UTC times; a request is tentative", async () => {
    const statuses = ["requested", "confirmed", "completed", "no_show"];
    const text = await feed(
      {},
      statuses.map((status) => row({ status })),
    );
    const [first] = events(text);
    expect(value(first, "UID")).toBe(ID);
    expect(value(first, "DTSTAMP")).toBe("20270301T081530Z");
    expect(value(first, "DTSTART")).toBe("20270310T090000Z");
    expect(value(first, "DTEND")).toBe("20270310T100000Z");
    expect(value(first, "SEQUENCE")).toBe("2");
    expect(events(text).map((event) => value(event, "STATUS"))).toEqual([
      "TENTATIVE",
      "CONFIRMED",
      "CONFIRMED",
      "CONFIRMED",
    ]);
  });

  it("is a published calendar that asks to be read again after an hour, with or without events", async () => {
    for (const list of [undefined, []]) {
      const text = await feed({}, list);
      const calendar = parseCalendar(text);
      expect(value(calendar, "PRODID")).toBe("-//Linkyo//Bookings Feed//EN");
      expect(value(calendar, "METHOD")).toBe("PUBLISH");
      expect(value(calendar, "CALSCALE")).toBe("GREGORIAN");
      expect(text).toContain("\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n");
      expect(text).toContain("\r\nX-PUBLISHED-TTL:PT1H\r\n");
      expect(events(text)).toHaveLength(list === undefined ? 1 : 0);
    }
  });

  it("is the same file for the same bookings, so its ETag holds", async () => {
    expect(await feed()).toBe(await feed());
  });
});

describe("reading booking_feed()'s answer", () => {
  it("answers null for no feed or anything that is not one", () => {
    for (const nothing of [null, undefined, 0, "", [], {}, { events: null }])
      expect(readFeed(nothing)).toBeNull();
  });

  it("falls back to German for a language it does not know", () => {
    expect(read(answer({ locale: null })).locale).toBe("de");
    expect(read(answer({ locale: "fr" })).locale).toBe("de");
    expect(read(answer({ locale: "ar" })).locale).toBe("ar");
  });

  it("drops a row that is no booking and keeps the rest", () => {
    const broken = [
      null,
      "x",
      row({ id: "not-a-uuid" }),
      row({ start: "gestern" }),
      row({ end: "2027-03-10T09:00:00+00:00" }),
      row({ status: "cancelled_owner" }),
      row({ sequence: -1 }),
    ];
    expect(read(answer({}, [...broken, row()])).events).toHaveLength(1);
  });

  it("keeps only the keys the file uses", () => {
    expect(Object.keys(read(answer({ ...PRIVATE }, [row({ ...PRIVATE })])).events[0] ?? {}).sort()).toEqual([
      "end",
      "firstName",
      "id",
      "sequence",
      "service",
      "start",
      "status",
      "updatedAt",
    ]);
  });
});
