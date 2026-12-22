import { describe, expect, it } from "vitest";

import { bookingInvite, buildCalendar, escapeText, foldLine, parseCalendar, unescapeText, type IcsComponent, type IcsProperty } from "./ics";

const UID = "8f14e45f-ceea-467a-9575-0b3c0c3a2f6e";
const ORGANIZER = { name: "Mila Sol über Linkyo", email: "termine@mail.linkyo.app" };
const VISITOR = { name: "Rita Muster", email: "rita@example.com" };

const invite = (overrides: Partial<Parameters<typeof bookingInvite>[0]> = {}) =>
  bookingInvite({
    method: "REQUEST",
    uid: UID,
    sequence: 0,
    stamp: new Date("2027-03-01T08:00:00Z"),
    start: new Date("2027-03-10T09:00:00Z"),
    end: new Date("2027-03-10T10:00:00Z"),
    summary: "Erstgespräch mit Mila Sol",
    location: "Video",
    description: "Verwalten: https://linkyo.app/de/b/abc · Referenz LK-7Q2M",
    organizer: ORGANIZER,
    attendee: VISITOR,
    ...overrides,
  });

/** The file's bytes cut at CRLF, without the last empty piece. */
const physicalLines = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  const lines: Uint8Array[] = [];
  let from = 0;
  for (let at = 0; at < bytes.length - 1; at++) {
    if (bytes[at] === 13 && bytes[at + 1] === 10) {
      lines.push(bytes.slice(from, at));
      from = at + 2;
      at++;
    }
  }
  expect(from, "the file ends with CRLF").toBe(bytes.length);
  return lines;
};

const event = (calendar: IcsComponent): IcsComponent => {
  const found = calendar.components.find((component) => component.name === "VEVENT");
  if (!found) throw new Error("no VEVENT");
  return found;
};
const props = (component: IcsComponent, name: string): IcsProperty[] => component.properties.filter((property) => property.name === name);
const one = (component: IcsComponent, name: string): IcsProperty => {
  const found = props(component, name);
  expect(found, name).toHaveLength(1);
  const [first] = found;
  if (!first) throw new Error(`no ${name}`);
  return first;
};

describe("folding (RFC 5545 §3.1)", () => {
  it("keeps every physical line at 75 octets or fewer and unfolds to the same line", () => {
    const line = `DESCRIPTION:${"a".repeat(200)}`;
    const folded = foldLine(line);
    const pieces = folded.split("\r\n");
    expect(pieces[0]).toHaveLength(75);
    for (const piece of pieces.slice(1)) {
      expect(piece.startsWith(" ")).toBe(true);
      expect(new TextEncoder().encode(piece).length).toBeLessThanOrEqual(75);
    }
    expect(folded.replaceAll("\r\n ", "")).toBe(line);
    expect(foldLine("SUMMARY:short")).toBe("SUMMARY:short");
  });

  it("never splits a UTF-8 character: Arabic and emoji over 75 octets", () => {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    let emojiOnFold = 0;
    // 0 to 3 ASCII characters in front move the emoji across the 75-octet boundary.
    for (let pad = 0; pad < 4; pad++) {
      const summary = `${"x".repeat(pad)}${"موعد استشارة مع ميلا سول في الاستوديو ".repeat(4)}${"🎉".repeat(24)}`;
      const text = invite({ summary, attendee: { name: "رنا العلي", email: "rana@example.com" } });
      // Each physical line is a whole string: no half of a surrogate pair at a fold (TextEncoder would hide one as U+FFFD).
      const strings = text.split("\r\n");
      for (const line of strings) expect(LONE_SURROGATE.test(line), JSON.stringify(line)).toBe(false);
      for (const [index, line] of strings.entries()) if (line.endsWith("🎉") && strings[index + 1]?.startsWith(" 🎉")) emojiOnFold++;
      for (const bytes of physicalLines(text)) {
        expect(bytes.length).toBeLessThanOrEqual(75);
        expect(() => decoder.decode(bytes)).not.toThrow();
        // No replacement character (EF BF BD) anywhere: nothing was mangled on the way to bytes.
        expect(Buffer.from(bytes).includes(Buffer.from([0xef, 0xbf, 0xbd]))).toBe(false);
      }
      const parsed = event(parseCalendar(text));
      expect(unescapeText(one(parsed, "SUMMARY").value)).toBe(summary);
      expect(one(parsed, "ATTENDEE").params.CN).toBe("رنا العلي");
    }
    // The fixture does put an emoji right at a fold.
    expect(emojiOnFold).toBeGreaterThan(0);
  });
});

describe("text values", () => {
  it("escapes backslash, semicolon, comma and line breaks", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf\rg")).toBe("a\\\\b\\;c\\,d\\ne\\nf\\ng");
    expect(unescapeText("a\\\\b\\;c\\,d\\ne\\Nf")).toBe("a\\b;c,d\ne\nf");
  });

  it("strips every other control character", () => {
    expect(escapeText("a\u0000b\u0007c\u001bd\u007fe\u0085f\tg")).toBe("abcdefg");
  });

  it("a name holding a line break and a property yields no property (injection)", () => {
    const evil = "Rita\r\nATTENDEE:mailto:evil@example.com\r\nX-INJECTED:1";
    const text = invite({ attendee: { name: evil, email: "rita@example.com" }, summary: evil, description: `Hallo\r\nORGANIZER:mailto:evil@example.com`, location: evil });
    const parsed = event(parseCalendar(text));
    expect(props(parsed, "ATTENDEE")).toHaveLength(1);
    expect(props(parsed, "ORGANIZER")).toHaveLength(1);
    expect(props(parsed, "X-INJECTED")).toHaveLength(0);
    expect(one(parsed, "ATTENDEE").value).toBe("mailto:rita@example.com");
    expect(text).not.toMatch(/\r\n(ATTENDEE|ORGANIZER):mailto:evil/);
    expect(text.split("\r\n").every((line) => !line.includes("\n") && !line.includes("\r"))).toBe(true);
  });

  it("refuses an address that is not one", () => {
    for (const email of ["rita@example.com\r\nX:1", "rita example.com", "rita@exa mple.com", "", "<rita@example.com>"]) {
      expect(() => invite({ attendee: { name: "Rita", email } }), JSON.stringify(email)).toThrow();
    }
  });

  it("refuses an address holding a control character (C0, DEL or C1), for the attendee and the organizer", () => {
    for (const email of ["v@x.com\u0000", "v\u0001@x.com", "v@x\u001f.com", "v@x.com\u007f", "v@x.com\u0085", "v@x\u009f.com"]) {
      expect(() => invite({ attendee: { name: "Rita", email } }), JSON.stringify(email)).toThrow(/ics: the attendee needs an e-mail address/);
      expect(() => invite({ organizer: { name: "Mila", email } }), JSON.stringify(email)).toThrow(/ics: the organizer needs an e-mail address/);
    }
    // eslint-disable-next-line no-control-regex -- the file holds no control character but the CRLF line ends.
    expect(invite()).not.toMatch(/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]/);
  });
});

describe("the booking invite (ADR 0110 §13)", () => {
  it("REQUEST: method, sequence, UTC times, status, organizer, one attendee, the alarm an hour before", () => {
    const text = invite();
    const calendar = parseCalendar(text);
    expect(calendar.name).toBe("VCALENDAR");
    expect(one(calendar, "VERSION").value).toBe("2.0");
    expect(one(calendar, "METHOD").value).toBe("REQUEST");
    const vevent = event(calendar);
    expect(one(vevent, "UID").value).toBe(UID);
    expect(one(vevent, "SEQUENCE").value).toBe("0");
    expect(one(vevent, "STATUS").value).toBe("CONFIRMED");
    expect(one(vevent, "DTSTAMP").value).toBe("20270301T080000Z");
    expect(one(vevent, "DTSTART").value).toBe("20270310T090000Z");
    expect(one(vevent, "DTEND").value).toBe("20270310T100000Z");
    expect(one(vevent, "ORGANIZER")).toEqual({ name: "ORGANIZER", params: { CN: ORGANIZER.name }, value: "mailto:termine@mail.linkyo.app" });
    expect(one(vevent, "ATTENDEE")).toEqual({ name: "ATTENDEE", params: { CN: VISITOR.name, PARTSTAT: "ACCEPTED", RSVP: "FALSE" }, value: "mailto:rita@example.com" });
    expect(unescapeText(one(vevent, "LOCATION").value)).toBe("Video");
    const alarm = vevent.components.find((component) => component.name === "VALARM");
    expect(alarm && one(alarm, "TRIGGER").value).toBe("-PT1H");
    expect(alarm && one(alarm, "ACTION").value).toBe("DISPLAY");
    expect(text).toContain(`\r\nUID:${UID}\r\n`);
  });

  it("CANCEL: the same UID, a higher sequence, cancelled, and still its organizer", () => {
    const vevent = event(parseCalendar(invite({ method: "CANCEL", sequence: 2 })));
    expect(one(parseCalendar(invite({ method: "CANCEL", sequence: 2 })), "METHOD").value).toBe("CANCEL");
    expect(one(vevent, "UID").value).toBe(UID);
    expect(one(vevent, "SEQUENCE").value).toBe("2");
    expect(one(vevent, "STATUS").value).toBe("CANCELLED");
    expect(props(vevent, "ORGANIZER")).toHaveLength(1);
    expect(props(vevent, "ATTENDEE")).toHaveLength(1);
  });

  it("the UID is the booking's bare UUID: no host, nothing from the site's address", () => {
    expect(event(parseCalendar(invite({ uid: UID.toUpperCase() }))).properties.find((p) => p.name === "UID")?.value).toBe(UID);
    for (const uid of [`${UID}@linkyo.app`, "booking-1", "", `${UID}\r\nX:1`]) expect(() => invite({ uid }), uid).toThrow(/UUID/);
    for (const sequence of [-1, 1.5, Number.NaN]) expect(() => invite({ sequence }), String(sequence)).toThrow(/sequence/);
    expect(() => invite({ end: new Date("2027-03-10T09:00:00Z") })).toThrow(/end/);
  });

  it("each copy names only its own recipient", () => {
    const creatorCopy = invite({ attendee: { name: "Mila Sol", email: "mila@example.com" }, description: "Im Dashboard: https://linkyo.app/de/app/bookings" });
    const visitorCopy = invite();
    expect(visitorCopy).not.toContain("mila@example.com");
    expect(creatorCopy).not.toContain("rita@example.com");
    expect(props(event(parseCalendar(creatorCopy)), "ATTENDEE")).toHaveLength(1);
  });

  it("round-trips through the parser: every text as it was given", () => {
    const summary = "Beratung; 60 Min., mit \\Backslash\\ und \"Anführungszeichen\"";
    const description = "Zeile eins,\nZeile zwei; mit Komma, Semikolon\nund: Doppelpunkt";
    const location = "Studio, Hinterhof 2; Berlin";
    const vevent = event(parseCalendar(invite({ summary, description, location, organizer: { name: "Mila \"Mi\" Sol: Studio; Berlin", email: "termine@mail.linkyo.app" } })));
    expect(unescapeText(one(vevent, "SUMMARY").value)).toBe(summary);
    expect(unescapeText(one(vevent, "DESCRIPTION").value)).toBe(description);
    expect(unescapeText(one(vevent, "LOCATION").value)).toBe(location);
    // A parameter value can hold no double quote (RFC 5545 §3.1); the rest of the name stays.
    expect(one(vevent, "ORGANIZER").params.CN).toBe("Mila Mi Sol: Studio; Berlin");
  });

  it("ends every line with CRLF, never a bare line feed", () => {
    const text = invite();
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });
});

describe("the general builder", () => {
  it("writes a calendar without a method, with a duration and a URL kept as given", () => {
    const text = buildCalendar({
      prodId: "-//Linkyo//Test//EN",
      events: [{ uid: "live-1@linkyo.app", stamp: new Date("2027-01-01T00:00:00Z"), start: new Date("2027-01-02T20:00:00Z"), duration: "PT1H", summary: "Live", url: "https://example.com/a,b;c" }],
    });
    const calendar = parseCalendar(text);
    expect(props(calendar, "METHOD")).toHaveLength(0);
    expect(one(event(calendar), "URL").value).toBe("https://example.com/a,b;c");
    expect(one(event(calendar), "DURATION").value).toBe("PT1H");
    for (const name of ["CALSCALE", "X-WR-CALNAME", "REFRESH-INTERVAL", "X-PUBLISHED-TTL"]) expect(props(calendar, name), name).toHaveLength(0);
  });
});

describe("a published calendar (the subscription feed, ADR 0110 §13)", () => {
  const feed = (overrides: Partial<Parameters<typeof buildCalendar>[0]> = {}) =>
    buildCalendar({ prodId: "-//Linkyo//Bookings Feed//EN", method: "PUBLISH", calscale: true, name: "Linkyo-Buchungen", refresh: "PT1H", events: [], ...overrides });

  it("names itself and says how often to come back, before its events", () => {
    const text = feed();
    const calendar = parseCalendar(text);
    expect(one(calendar, "CALSCALE").value).toBe("GREGORIAN");
    expect(one(calendar, "METHOD").value).toBe("PUBLISH");
    expect(one(calendar, "X-WR-CALNAME").value).toBe("Linkyo-Buchungen");
    expect(one(calendar, "REFRESH-INTERVAL")).toEqual({ name: "REFRESH-INTERVAL", params: { VALUE: "DURATION" }, value: "PT1H" });
    expect(one(calendar, "X-PUBLISHED-TTL").value).toBe("PT1H");
    expect(calendar.components.filter((component) => component.name === "VEVENT")).toHaveLength(0);
    expect(text).toContain("\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n");
  });

  it("holds a component even without an event, as RFC 5545 §3.6 asks: UTC as a time zone, which shows nothing", () => {
    const text = feed();
    const [zone, ...rest] = parseCalendar(text).components;
    expect(rest).toEqual([]);
    expect(zone?.name).toBe("VTIMEZONE");
    if (!zone) return;
    expect(one(zone, "TZID").value).toBe("Etc/UTC");
    expect(zone.components.map((component) => component.name)).toEqual(["STANDARD"]);
    const [standard] = zone.components;
    expect(standard?.properties.map(({ name, value }) => `${name}:${value}`)).toEqual([
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0000",
      "TZOFFSETTO:+0000",
    ]);
    // The same bytes every time (the feed's ETag), and nothing of it beside an event.
    expect(feed()).toBe(text);
    const event = { uid: "a", stamp: new Date(0), start: new Date(0), end: new Date(3_600_000), summary: "Buchung" };
    expect(feed({ events: [event] })).not.toContain("VTIMEZONE");
  });

  it("escapes the name, so a line break in it adds no property", () => {
    const text = feed({ name: "Mila; Sol,\r\nX-INJECTED:1" });
    const calendar = parseCalendar(text);
    expect(props(calendar, "X-INJECTED")).toHaveLength(0);
    expect(unescapeText(one(calendar, "X-WR-CALNAME").value)).toBe("Mila; Sol,\nX-INJECTED:1");
  });

  it("refuses a refresh time that is not a duration ahead", () => {
    for (const refresh of ["1 hour", "", "-PT1H", "P", "PT", "PT1H\r\nX-INJECTED:1"]) expect(() => feed({ refresh }), JSON.stringify(refresh)).toThrow(/refresh/);
  });
});
