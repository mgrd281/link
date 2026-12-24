import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  CALENDAR_DEFAULT_MAX_SPANS,
  CALENDAR_PARSE_MS,
  CalendarParseError,
  parseBusy,
  type BusySpan,
} from "./ical-import";

// ── The test's world (ADR 0110 §13; spec B.6) ────────────────────────────────────────────────────────────────────────

const NOW = Date.parse("2027-03-01T08:00:00Z");
const ZONE = "Europe/Berlin";
const WINDOW = { windowFrom: new Date("2027-02-28T08:00:00Z"), windowTo: new Date("2027-06-01T00:00:00Z") };
const OWN = new Set(["0b7e0b7e-0000-4000-8000-000000000001", "0b7e0b7e-0000-4000-8000-000000000002"]);

type Options = Partial<Parameters<typeof parseBusy>[1]>;

const read = (text: string, options: Options = {}) =>
  parseBusy(text, { zone: ZONE, ...WINDOW, ownIds: OWN, now: () => NOW, ...options });
const spansOf = (text: string, options: Options = {}) => read(text, options).spans;
const startsOf = (text: string, options: Options = {}) => spansOf(text, options).map((span) => span.start);

const fixture = (name: string) =>
  readFileSync(new URL(`../__fixtures__/ical/${name}.synthetic.ics`, import.meta.url), "utf8");

/** "2027-03-01T08:00" (UTC) → the ISO form the parser writes. */
const utc = (minute: string) => `${minute}:00.000Z`;
const busy = (start: string, end: string, allDay = false): BusySpan => ({
  start: utc(start),
  end: utc(end),
  allDay,
});

const CRLF = "\r\n";
const calendar = (...lines: (string | string[])[]) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Linkyo//Parser test//EN",
    ...lines.flat(),
    "END:VCALENDAR",
    "",
  ].join(CRLF);
let uids = 0;
const vevent = (...props: string[]) => [
  "BEGIN:VEVENT",
  `UID:test-${String((uids += 1))}@example.org`,
  "DTSTAMP:20270101T000000Z",
  ...props,
  "END:VEVENT",
];
const veventWithUid = (uid: string, ...props: string[]) => [
  "BEGIN:VEVENT",
  `UID:${uid}`,
  "DTSTAMP:20270101T000000Z",
  ...props,
  "END:VEVENT",
];

/** What `work` throws (undefined when it returns). */
const thrownBy = (work: () => unknown): unknown => {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** The EU rules as a VTIMEZONE of offsets only, under a name no table knows. */
const OFFSETS_ONLY = (tzid: string) => [
  "BEGIN:VTIMEZONE",
  `TZID:${tzid}`,
  "BEGIN:STANDARD",
  "DTSTART:19701025T030000",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700329T020000",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
];

// ── The provider fixtures (synthetic; README.md in the fixtures folder) ─────────────────────────────────────────────

const GOOGLE: BusySpan[] = [
  busy("2027-03-01T08:00", "2027-03-01T09:00"),
  busy("2027-03-03T08:00", "2027-03-03T09:00"),
  busy("2027-03-05T15:00", "2027-03-05T16:00"),
  busy("2027-03-08T08:00", "2027-03-08T09:00"),
  // 03-10: EXDATE. 03-17: moved to 03-18 14:00 Berlin.
  busy("2027-03-15T08:00", "2027-03-15T09:00"),
  busy("2027-03-18T13:00", "2027-03-18T14:00"),
  busy("2027-03-22T08:00", "2027-03-22T09:00"),
  // 03-24: cancelled. Summer time from 03-28: 09:00 Berlin is 07:00Z.
  busy("2027-03-29T07:00", "2027-03-29T08:00"),
  busy("2027-03-31T07:00", "2027-03-31T08:00"),
  busy("2027-04-05T07:00", "2027-04-05T08:00"),
  busy("2027-04-11T22:00", "2027-04-14T22:00", true),
];

const OUTLOOK: BusySpan[] = [
  busy("2027-02-28T15:00", "2027-02-28T16:00"),
  busy("2027-03-09T09:00", "2027-03-09T10:00"),
  busy("2027-03-12T12:00", "2027-03-12T13:30"),
  busy("2027-03-31T14:00", "2027-03-31T15:00"),
  busy("2027-04-19T22:00", "2027-04-20T22:00", true),
  // 04-13: EXDATE. 04-30 16:00 moved to 04-29 08:00.
  busy("2027-04-29T06:00", "2027-04-29T07:00"),
  busy("2027-05-11T08:00", "2027-05-11T09:00"),
  busy("2027-05-31T14:00", "2027-05-31T15:00"),
];

const ICLOUD: BusySpan[] = [
  busy("2027-03-15T13:00", "2027-03-15T14:00"),
  busy("2027-03-16T17:00", "2027-03-16T18:30"),
  busy("2027-03-22T06:00", "2027-03-22T06:30"),
  busy("2027-03-23T06:00", "2027-03-23T06:30"),
  // 03-24: EXDATE. 03-25 07:00 moved to 08:00.
  busy("2027-03-25T07:00", "2027-03-25T07:30"),
  busy("2027-03-26T06:00", "2027-03-26T06:30"),
  // The RDATE, after the change to summer time.
  busy("2027-03-29T05:00", "2027-03-29T05:30"),
  busy("2027-04-02T12:00", "2027-04-02T13:30"),
  busy("2027-04-07T08:00", "2027-04-07T08:15"),
  busy("2027-04-08T09:30", "2027-04-08T10:00"),
  busy("2027-04-30T22:00", "2027-05-01T22:00", true),
];

describe("parseBusy: the synthetic provider fixtures", () => {
  it("keeps the line ends of each provider's style: CRLF for Google and Outlook, LF only for iCloud", () => {
    expect(
      fixture("google")
        .split("\n")
        .slice(0, -1)
        .every((line) => line.endsWith("\r")),
    ).toBe(true);
    expect(
      fixture("outlook")
        .split("\n")
        .slice(0, -1)
        .every((line) => line.endsWith("\r")),
    ).toBe(true);
    expect(fixture("icloud")).not.toContain("\r");
  });

  it("Google: weekly series with EXDATE, a moved and a cancelled instance, all-day, transparent, own booking, UTC", () => {
    const { spans, stats } = read(fixture("google"));
    expect(spans).toEqual(GOOGLE);
    expect(stats).toEqual({
      events: 9,
      instances: 11,
      skipped: 3,
      unsupported: 0,
      zoneGuessed: 0,
      truncated: false,
    });
  });

  it("Outlook: Windows zone names, monthly 2TU and last-day series, a moved instance, free, tentative, cancelled", () => {
    const { spans, stats } = read(fixture("outlook"));
    expect(spans).toEqual(OUTLOOK);
    expect(stats).toEqual({
      events: 8,
      instances: 8,
      skipped: 3,
      unsupported: 0,
      zoneGuessed: 0,
      truncated: false,
    });
  });

  it("iCloud: LF only, New York, floating, COUNT with RDATE and EXDATE, DURATION, HOURLY, quoted TZID", () => {
    const { spans, stats } = read(fixture("icloud"));
    expect(spans).toEqual(ICLOUD);
    expect(stats).toEqual({
      events: 10,
      instances: 11,
      skipped: 2,
      unsupported: 1,
      zoneGuessed: 0,
      truncated: false,
    });
  });
});

// ── 1. RRULE ─────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("RRULE", () => {
  it("expands in the event's wall time: a 09:00 Berlin instance moves from 08:00Z to 07:00Z on 2027-03-28", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270327T090000",
        "DTEND;TZID=Europe/Berlin:20270327T100000",
        "RRULE:FREQ=DAILY;COUNT=3",
      ),
    );
    expect(spansOf(text)).toEqual([
      busy("2027-03-27T08:00", "2027-03-27T09:00"),
      busy("2027-03-28T07:00", "2027-03-28T08:00"),
      busy("2027-03-29T07:00", "2027-03-29T08:00"),
    ]);
  });

  // The examples of RFC 5545 §3.8.5.3, read by an account in New York over 1997–2000.
  const RFC = {
    zone: "America/New_York",
    windowFrom: new Date("1997-01-01T00:00:00Z"),
    windowTo: new Date("2001-01-01T00:00:00Z"),
  };
  const rfc = (dtstart: string, ...props: string[]) =>
    startsOf(
      calendar(vevent(`DTSTART;TZID=America/New_York:${dtstart}`, "DURATION:PT1H", ...props)),
      RFC,
    ).map((start) => start.slice(0, 16));

  it.each([
    [
      "every 10 days, 5 times",
      "19970902T090000",
      ["RRULE:FREQ=DAILY;INTERVAL=10;COUNT=5"],
      ["1997-09-02T13:00", "1997-09-12T13:00", "1997-09-22T13:00", "1997-10-02T13:00", "1997-10-12T13:00"],
    ],
    [
      "every other week on Tuesday and Sunday, week from Monday",
      "19970805T090000",
      ["RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO"],
      ["1997-08-05T13:00", "1997-08-10T13:00", "1997-08-19T13:00", "1997-08-24T13:00"],
    ],
    [
      "every other week on Tuesday and Sunday, week from Sunday",
      "19970805T090000",
      ["RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU"],
      ["1997-08-05T13:00", "1997-08-17T13:00", "1997-08-19T13:00", "1997-08-31T13:00"],
    ],
    [
      "monthly on the first Friday",
      "19970905T090000",
      ["RRULE:FREQ=MONTHLY;COUNT=4;BYDAY=1FR"],
      ["1997-09-05T13:00", "1997-10-03T13:00", "1997-11-07T14:00", "1997-12-05T14:00"],
    ],
    [
      "every other month on the first and last Sunday",
      "19970907T090000",
      ["RRULE:FREQ=MONTHLY;INTERVAL=2;COUNT=6;BYDAY=1SU,-1SU"],
      [
        "1997-09-07T13:00",
        "1997-09-28T13:00",
        "1997-11-02T14:00",
        "1997-11-30T14:00",
        "1998-01-04T14:00",
        "1998-01-25T14:00",
      ],
    ],
    [
      "monthly on the second-to-last day",
      "19970929T090000",
      ["RRULE:FREQ=MONTHLY;BYMONTHDAY=-2;COUNT=4"],
      ["1997-09-29T13:00", "1997-10-30T14:00", "1997-11-29T14:00", "1997-12-30T14:00"],
    ],
    [
      "monthly on the second-to-last day, DTSTART off the rule",
      "19970928T090000",
      ["RRULE:FREQ=MONTHLY;BYMONTHDAY=-2;COUNT=4"],
      ["1997-09-28T13:00", "1997-09-29T13:00", "1997-10-30T14:00", "1997-11-29T14:00"],
    ],
    [
      "the third of Tuesday, Wednesday or Thursday each month (BYSETPOS)",
      "19970904T090000",
      ["RRULE:FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3"],
      ["1997-09-04T13:00", "1997-10-07T13:00", "1997-11-06T14:00"],
    ],
    [
      "the last work day of the month (BYSETPOS=-1)",
      "19970930T090000",
      ["RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3"],
      ["1997-09-30T13:00", "1997-10-31T14:00", "1997-11-28T14:00"],
    ],
    [
      "yearly in June and July",
      "19970610T090000",
      ["RRULE:FREQ=YEARLY;COUNT=4;BYMONTH=6,7"],
      ["1997-06-10T13:00", "1997-07-10T13:00", "1998-06-10T13:00", "1998-07-10T13:00"],
    ],
    [
      "every Friday the 13th (DTSTART itself left out by EXDATE)",
      "19970902T090000",
      ["EXDATE;TZID=America/New_York:19970902T090000", "RRULE:FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13"],
      ["1998-02-13T14:00", "1998-03-13T14:00", "1998-11-13T14:00", "1999-08-13T13:00", "2000-10-13T13:00"],
    ],
  ])("RFC 5545: %s", (_name, dtstart, props, expected) => {
    expect(rfc(dtstart, ...props)).toEqual(expected);
  });

  it("YEARLY with BYDAY and no BYMONTH counts the weekday within the year", () => {
    // The 20th Monday of the year (RFC 5545's example): 1997-05-19, 1998-05-18, 1999-05-17.
    expect(rfc("19970519T090000", "RRULE:FREQ=YEARLY;BYDAY=20MO;COUNT=3")).toEqual([
      "1997-05-19T13:00",
      "1998-05-18T13:00",
      "1999-05-17T13:00",
    ]);
  });

  it("jumps ahead without COUNT: a daily series begun in 1990 still blocks 2027", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:19900101T120000",
        "DTEND;TZID=Europe/Berlin:19900101T130000",
        "RRULE:FREQ=DAILY",
      ),
    );
    expect(
      spansOf(text, {
        windowFrom: new Date("2027-03-01T00:00:00Z"),
        windowTo: new Date("2027-03-03T00:00:00Z"),
      }),
    ).toEqual([busy("2027-03-01T11:00", "2027-03-01T12:00"), busy("2027-03-02T11:00", "2027-03-02T12:00")]);
  });

  it("stops after 10,000 steps per event: a daily rule with a huge COUNT from 1990 never reaches 2027", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:19900101T120000",
        "DTEND;TZID=Europe/Berlin:19900101T130000",
        "RRULE:FREQ=DAILY;COUNT=1000000",
      ),
    );
    expect(spansOf(text)).toEqual([]);
  });

  it("counts COUNT from DTSTART, the instances EXDATE leaves out included", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270302T090000",
        "DTEND;TZID=Europe/Berlin:20270302T100000",
        "RRULE:FREQ=DAILY;COUNT=3",
        "EXDATE;TZID=Europe/Berlin:20270303T090000",
      ),
    );
    expect(startsOf(text)).toEqual([utc("2027-03-02T08:00"), utc("2027-03-04T08:00")]);
  });

  it("keeps DTSTART as the first instance even when it does not fit the rule", () => {
    // 2027-03-02 is a Tuesday; the rule says Mondays.
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270302T090000",
        "DTEND;TZID=Europe/Berlin:20270302T100000",
        "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=2",
      ),
    );
    expect(startsOf(text)).toEqual([utc("2027-03-02T08:00"), utc("2027-03-08T08:00")]);
  });

  it.each([
    ["a UTC date-time, inclusive", "UNTIL=20270303T080000Z"],
    ["a local date-time in the event's zone, inclusive", "UNTIL=20270303T090000"],
    ["a date, inclusive", "UNTIL=20270303"],
  ])("stops at UNTIL as %s", (_name, until) => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270301T090000",
        "DTEND;TZID=Europe/Berlin:20270301T100000",
        `RRULE:FREQ=DAILY;${until}`,
      ),
    );
    expect(startsOf(text)).toEqual([
      utc("2027-03-01T08:00"),
      utc("2027-03-02T08:00"),
      utc("2027-03-03T08:00"),
    ]);
  });

  it("skips dates a month or year does not have: the 31st, and 29 February", () => {
    const monthly = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270131T090000",
        "DTEND;TZID=Europe/Berlin:20270131T100000",
        "RRULE:FREQ=MONTHLY;COUNT=3",
      ),
    );
    expect(startsOf(monthly, { windowFrom: new Date("2027-01-01T00:00:00Z") })).toEqual([
      utc("2027-01-31T08:00"),
      utc("2027-03-31T07:00"),
      utc("2027-05-31T07:00"),
    ]);
    const leap = calendar(vevent("DTSTART;VALUE=DATE:20240229", "RRULE:FREQ=YEARLY"));
    expect(
      startsOf(leap, {
        windowFrom: new Date("2025-01-01T00:00:00Z"),
        windowTo: new Date("2029-01-01T00:00:00Z"),
      }),
    ).toEqual([utc("2028-02-28T23:00")]);
  });

  it("adds RDATE instances in all three forms: DATE-TIME, PERIOD with an end, PERIOD with a duration", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270301T090000",
        "DTEND;TZID=Europe/Berlin:20270301T100000",
        "RDATE;TZID=Europe/Berlin:20270302T090000,20270303T090000",
        "RDATE;VALUE=PERIOD:20270304T120000Z/20270304T150000Z",
        "RDATE;VALUE=PERIOD:20270305T120000Z/PT30M",
        "RDATE;TZID=Europe/Berlin:20270301T090000",
      ),
    );
    expect(spansOf(text)).toEqual([
      busy("2027-03-01T08:00", "2027-03-01T09:00"),
      busy("2027-03-02T08:00", "2027-03-02T09:00"),
      busy("2027-03-03T08:00", "2027-03-03T09:00"),
      busy("2027-03-04T12:00", "2027-03-04T15:00"),
      busy("2027-03-05T12:00", "2027-03-05T12:30"),
    ]);
  });
});

// ── 2. EXDATE ────────────────────────────────────────────────────────────────────────────────────────────────────────

describe("EXDATE", () => {
  it("removes exactly the instance, in TZID, UTC and comma-list forms and over several lines", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270301T090000",
        "DTEND;TZID=Europe/Berlin:20270301T100000",
        "RRULE:FREQ=DAILY;COUNT=6",
        "EXDATE;TZID=Europe/Berlin:20270302T090000",
        "EXDATE:20270303T080000Z,20270304T080000Z",
        "EXDATE;TZID=Europe/Berlin:20270305T100000",
      ),
    );
    // 03-05 10:00 is no instance (the series is at 09:00): nothing is removed for it.
    expect(startsOf(text)).toEqual([
      utc("2027-03-01T08:00"),
      utc("2027-03-05T08:00"),
      utc("2027-03-06T08:00"),
    ]);
  });

  it("removes an all-day instance by its date (VALUE=DATE)", () => {
    const text = calendar(
      vevent(
        "DTSTART;VALUE=DATE:20270301",
        "DTEND;VALUE=DATE:20270302",
        "RRULE:FREQ=WEEKLY;COUNT=3",
        "EXDATE;VALUE=DATE:20270308",
      ),
    );
    expect(spansOf(text)).toEqual([
      busy("2027-02-28T23:00", "2027-03-01T23:00", true),
      busy("2027-03-14T23:00", "2027-03-15T23:00", true),
    ]);
  });

  it("removes an all-day instance named by midnight of its date in any zone, and no other day", () => {
    const weekly = (exdate: string) =>
      startsOf(
        calendar(
          vevent(
            "DTSTART;VALUE=DATE:20270301",
            "DTEND;VALUE=DATE:20270302",
            "RRULE:FREQ=WEEKLY;COUNT=3",
            exdate,
          ),
        ),
      );
    const left = [utc("2027-02-28T23:00"), utc("2027-03-14T23:00")];
    expect(weekly("EXDATE:20270308T000000Z")).toEqual(left);
    expect(weekly("EXDATE;TZID=Eastern Standard Time:20270308T000000")).toEqual(left);
    expect(weekly("EXDATE;TZID=Europe/Berlin:20270308T000000")).toEqual(left);
    expect(weekly("EXDATE:20270308T000000")).toEqual(left);
    // Midnight in Berlin written in UTC names the 8th alone: the 7th of a daily series stays busy.
    const daily = calendar(
      vevent(
        "DTSTART;VALUE=DATE:20270306",
        "DTEND;VALUE=DATE:20270307",
        "RRULE:FREQ=DAILY;COUNT=5",
        "EXDATE:20270307T230000Z",
      ),
    );
    expect(spansOf(daily)).toEqual([
      busy("2027-03-05T23:00", "2027-03-07T23:00", true),
      busy("2027-03-08T23:00", "2027-03-10T23:00", true),
    ]);
  });
});

// ── 3. RECURRENCE-ID ─────────────────────────────────────────────────────────────────────────────────────────────────

describe("RECURRENCE-ID", () => {
  it("puts a moved instance at its new time and frees the old one (each fixture)", () => {
    const google = startsOf(fixture("google"));
    expect(google).toContain(utc("2027-03-18T13:00"));
    expect(google).not.toContain(utc("2027-03-17T08:00"));
    const outlook = startsOf(fixture("outlook"));
    expect(outlook).toContain(utc("2027-04-29T06:00"));
    expect(outlook).not.toContain(utc("2027-04-30T14:00"));
    const icloud = startsOf(fixture("icloud"));
    expect(icloud).toContain(utc("2027-03-25T07:00"));
    expect(icloud).not.toContain(utc("2027-03-25T06:00"));
  });

  it("frees an instance whose override is cancelled", () => {
    expect(startsOf(fixture("google"))).not.toContain(utc("2027-03-24T08:00"));
  });

  it("works when the override comes before its series in the file, and for all-day series", () => {
    const uid = "allday-series@example.org";
    const text = calendar(
      veventWithUid(
        uid,
        "RECURRENCE-ID;VALUE=DATE:20270302",
        "DTSTART;VALUE=DATE:20270304",
        "DTEND;VALUE=DATE:20270305",
      ),
      veventWithUid(
        uid,
        "DTSTART;VALUE=DATE:20270301",
        "DTEND;VALUE=DATE:20270302",
        "RRULE:FREQ=DAILY;COUNT=2",
      ),
    );
    // 03-01 and the override on 03-04; 03-02 is gone. Separate all-day days stay separate spans.
    expect(spansOf(text)).toEqual([
      busy("2027-02-28T23:00", "2027-03-01T23:00", true),
      busy("2027-03-03T23:00", "2027-03-04T23:00", true),
    ]);
  });

  it("gives an override without DTEND or DURATION the length of its series", () => {
    const uid = "length@example.org";
    const text = calendar(
      veventWithUid(
        uid,
        "DTSTART;TZID=Europe/Berlin:20270301T090000",
        "DTEND;TZID=Europe/Berlin:20270301T103000",
        "RRULE:FREQ=DAILY;COUNT=2",
      ),
      veventWithUid(
        uid,
        "RECURRENCE-ID;TZID=Europe/Berlin:20270302T090000",
        "DTSTART;TZID=Europe/Berlin:20270302T140000",
      ),
    );
    expect(spansOf(text)).toEqual([
      busy("2027-03-01T08:00", "2027-03-01T09:30"),
      busy("2027-03-02T13:00", "2027-03-02T14:30"),
    ]);
  });

  it("keeps an override whose series is not in the file (an invitation to one instance)", () => {
    const text = calendar(
      veventWithUid(
        "orphan@example.org",
        "RECURRENCE-ID:20270302T080000Z",
        "DTSTART:20270302T100000Z",
        "DTEND:20270302T110000Z",
      ),
    );
    expect(spansOf(text)).toEqual([busy("2027-03-02T10:00", "2027-03-02T11:00")]);
  });

  it("treats RANGE=THISANDFUTURE as one moved instance", () => {
    const uid = "range@example.org";
    const text = calendar(
      veventWithUid(uid, "DTSTART:20270301T080000Z", "DTEND:20270301T090000Z", "RRULE:FREQ=DAILY;COUNT=3"),
      veventWithUid(
        uid,
        "RECURRENCE-ID;RANGE=THISANDFUTURE:20270302T080000Z",
        "DTSTART:20270302T100000Z",
        "DTEND:20270302T110000Z",
      ),
    );
    expect(startsOf(text)).toEqual([
      utc("2027-03-01T08:00"),
      utc("2027-03-02T10:00"),
      utc("2027-03-03T08:00"),
    ]);
  });

  it("moves an all-day instance that RECURRENCE-ID names by midnight of its date in UTC: the old day is free", () => {
    const uid = "allday-utc@example.org";
    const text = calendar(
      veventWithUid(
        uid,
        "DTSTART;VALUE=DATE:20270301",
        "DTEND;VALUE=DATE:20270302",
        "RRULE:FREQ=WEEKLY;COUNT=2",
      ),
      veventWithUid(
        uid,
        "RECURRENCE-ID:20270308T000000Z",
        "DTSTART;VALUE=DATE:20270309",
        "DTEND;VALUE=DATE:20270310",
      ),
    );
    expect(startsOf(text)).toEqual([utc("2027-02-28T23:00"), utc("2027-03-08T23:00")]);
  });
});

// ── 4. Free, cancelled, tentative ────────────────────────────────────────────────────────────────────────────────────

describe("free and cancelled events", () => {
  it("gives no span for TRANSP:TRANSPARENT, STATUS:CANCELLED or Outlook's FREE; TENTATIVE and OOF block", () => {
    expect(startsOf(fixture("google"))).not.toContain(utc("2027-03-02T11:00"));
    expect(startsOf(fixture("icloud"))).not.toContain(utc("2027-04-09T10:00"));
    expect(startsOf(fixture("icloud"))).not.toContain(utc("2027-04-10T08:00"));
    const outlook = startsOf(fixture("outlook"));
    expect(outlook).not.toContain(utc("2027-03-11T13:00"));
    expect(outlook).not.toContain(utc("2027-03-17T10:00"));
    expect(outlook).toContain(utc("2027-03-12T12:00"));
    expect(outlook).toContain(utc("2027-04-19T22:00"));
  });

  it.each([
    ["TRANSP:TRANSPARENT", true],
    ["STATUS:CANCELLED", true],
    ["X-MICROSOFT-CDO-BUSYSTATUS:FREE", true],
    ["X-MICROSOFT-CDO-BUSYSTATUS:TENTATIVE", false],
    ["X-MICROSOFT-CDO-BUSYSTATUS:BUSY", false],
    ["X-MICROSOFT-CDO-BUSYSTATUS:OOF", false],
    ["STATUS:TENTATIVE", false],
    ["TRANSP:OPAQUE", false],
  ])("%s → free: %s", (property, free) => {
    const { spans, stats } = read(
      calendar(vevent("DTSTART:20270302T100000Z", "DTEND:20270302T110000Z", property)),
    );
    expect(spans).toEqual(free ? [] : [busy("2027-03-02T10:00", "2027-03-02T11:00")]);
    expect(stats.skipped).toBe(free ? 1 : 0);
  });

  it("lets any sign of free win: TRANSP:TRANSPARENT with Outlook's BUSY is free", () => {
    expect(
      spansOf(
        calendar(
          vevent(
            "DTSTART:20270302T100000Z",
            "DTEND:20270302T110000Z",
            "TRANSP:TRANSPARENT",
            "X-MICROSOFT-CDO-BUSYSTATUS:BUSY",
          ),
        ),
      ),
    ).toEqual([]);
  });

  it("frees every instance of a cancelled series", () => {
    expect(
      spansOf(
        calendar(
          vevent(
            "DTSTART:20270302T100000Z",
            "DTEND:20270302T110000Z",
            "RRULE:FREQ=DAILY;COUNT=5",
            "STATUS:CANCELLED",
          ),
        ),
      ),
    ).toEqual([]);
  });
});

// ── 5. All-day ───────────────────────────────────────────────────────────────────────────────────────────────────────

describe("all-day events", () => {
  it("spans local midnight to local midnight in the account's zone, the end date exclusive", () => {
    expect(spansOf(fixture("google")).filter((span) => span.allDay)).toEqual([
      busy("2027-04-11T22:00", "2027-04-14T22:00", true),
    ]);
  });

  it("lasts one day without DTEND, and a bare YYYYMMDD is a date", () => {
    expect(spansOf(calendar(vevent("DTSTART;VALUE=DATE:20270310")))).toEqual([
      busy("2027-03-09T23:00", "2027-03-10T23:00", true),
    ]);
    expect(spansOf(calendar(vevent("DTSTART:20270310")))).toEqual([
      busy("2027-03-09T23:00", "2027-03-10T23:00", true),
    ]);
  });

  it("is 23 hours long on the day summer time starts, and takes DURATION in days and weeks", () => {
    expect(spansOf(calendar(vevent("DTSTART;VALUE=DATE:20270328", "DTEND;VALUE=DATE:20270329")))).toEqual([
      busy("2027-03-27T23:00", "2027-03-28T22:00", true),
    ]);
    expect(spansOf(calendar(vevent("DTSTART;VALUE=DATE:20270310", "DURATION:P2D")))).toEqual([
      busy("2027-03-09T23:00", "2027-03-11T23:00", true),
    ]);
    expect(spansOf(calendar(vevent("DTSTART;VALUE=DATE:20270310", "DURATION:P1W")))).toEqual([
      busy("2027-03-09T23:00", "2027-03-16T23:00", true),
    ]);
  });

  it("reads dates in the account's zone, whatever zone the file names", () => {
    expect(spansOf(calendar(vevent("DTSTART;VALUE=DATE:20270310")), { zone: "America/New_York" })).toEqual([
      busy("2027-03-10T05:00", "2027-03-11T05:00", true),
    ]);
  });

  it("flags timed events Outlook marks X-MICROSOFT-CDO-ALLDAYEVENT:TRUE", () => {
    const text = calendar(
      vevent(
        "DTSTART;TZID=W. Europe Standard Time:20270310T000000",
        "DTEND;TZID=W. Europe Standard Time:20270311T000000",
        "X-MICROSOFT-CDO-ALLDAYEVENT:TRUE",
      ),
    );
    expect(spansOf(text)).toEqual([busy("2027-03-09T23:00", "2027-03-10T23:00", true)]);
  });
});

// ── 6.–8. Zones ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe("zones", () => {
  it("reads Windows zone names through the table: W. Europe Standard Time equals Europe/Berlin", () => {
    const berlin = fixture("outlook").replaceAll("W. Europe Standard Time", "Europe/Berlin");
    expect(spansOf(berlin)).toEqual(OUTLOOK);
    expect(spansOf(fixture("outlook"))).toEqual(spansOf(berlin));
  });

  it("falls back to the file's VTIMEZONE rules for an unknown name (Outlook's own VTIMEZONE)", () => {
    const custom = fixture("outlook").replaceAll("W. Europe Standard Time", "Customized Time Zone");
    const { spans, stats } = read(custom);
    expect(spans).toEqual(OUTLOOK);
    expect(stats.zoneGuessed).toBe(0);
  });

  it("gives an offsets-only VTIMEZONE with the EU rules the same instants as Europe/Berlin, gaps and overlaps included", () => {
    const year = { windowFrom: new Date("2027-01-01T00:00:00Z"), windowTo: new Date("2028-01-01T00:00:00Z") };
    const times = [
      "20270115T093000",
      "20270328T013000",
      "20270328T023000",
      "20270328T040000",
      "20270615T120000",
      "20271031T013000",
      "20271031T023000",
      "20271031T033000",
      "20271215T180000",
    ];
    const events = (tzid: string) =>
      times.map((time) => vevent(`DTSTART;TZID=${tzid}:${time}`, "DURATION:PT10M"));
    const custom = spansOf(
      calendar(OFFSETS_ONLY("Mitteleuropa (eigene Regeln)"), ...events("Mitteleuropa (eigene Regeln)")),
      year,
    );
    const berlin = spansOf(calendar(...events("Europe/Berlin")), year);
    expect(custom).toEqual(berlin);
    expect(berlin.map((span) => span.start.slice(0, 16))).toEqual([
      "2027-01-15T08:30",
      "2027-03-28T00:30",
      // 02:30 does not happen on 2027-03-28: the later instant (as 03:30), exactly as lib/time/zoned.ts wallToInstant.
      "2027-03-28T01:30",
      "2027-03-28T02:00",
      "2027-06-15T10:00",
      "2027-10-30T23:30",
      // 02:30 happens twice on 2027-10-31: the earlier instant.
      "2027-10-31T00:30",
      "2027-10-31T02:30",
      "2027-12-15T17:00",
    ]);
  });

  it("uses a VTIMEZONE's X-LIC-LOCATION when it names an IANA zone", () => {
    const text = calendar(
      ["BEGIN:VTIMEZONE", "TZID:Eastern (custom)", "X-LIC-LOCATION:America/New_York", "END:VTIMEZONE"],
      vevent("DTSTART;TZID=Eastern (custom):20270315T090000", "DURATION:PT1H"),
    );
    expect(spansOf(text)).toEqual([busy("2027-03-15T13:00", "2027-03-15T14:00")]);
  });

  it("guesses the account's zone for an unknown TZID without a VTIMEZONE, and counts it once per event", () => {
    const { spans, stats } = read(
      calendar(
        vevent("DTSTART;TZID=Somewhere/Else:20270310T090000", "DTEND;TZID=Somewhere/Else:20270310T100000"),
      ),
    );
    expect(spans).toEqual([busy("2027-03-10T08:00", "2027-03-10T09:00")]);
    expect(stats.zoneGuessed).toBe(1);
  });

  it("reads floating times in the account's zone (iCloud), quoted TZIDs, and the /mozilla.org/…/ prefix", () => {
    expect(spansOf(fixture("icloud"))).toContainEqual(busy("2027-03-16T17:00", "2027-03-16T18:30"));
    expect(spansOf(fixture("icloud"))).toContainEqual(busy("2027-04-08T09:30", "2027-04-08T10:00"));
    const prefixed = calendar(
      vevent(
        "DTSTART;TZID=/mozilla.org/20070129_1/Europe/Berlin:20270310T090000",
        "DTEND;TZID=/mozilla.org/20070129_1/Europe/Berlin:20270310T100000",
      ),
    );
    expect(read(prefixed)).toMatchObject({
      spans: [busy("2027-03-10T08:00", "2027-03-10T09:00")],
      stats: { zoneGuessed: 0 },
    });
    const floating = calendar(vevent("DTSTART:20270310T090000", "DTEND:20270310T100000"));
    expect(spansOf(floating, { zone: "Asia/Tokyo" })).toEqual([busy("2027-03-10T00:00", "2027-03-10T01:00")]);
  });

  it("reads Outlook's tzone://Microsoft/ names, quoted or not (its colon is no value separator), and the UTC name", () => {
    const text = calendar(
      vevent("DTSTART;TZID=tzone://Microsoft/Utc:20270310T090000", "DTEND;TZID=UTC:20270310T100000"),
      vevent('DTSTART;TZID="tzone://Microsoft/W. Europe Standard Time":20270311T090000', "DURATION:PT1H"),
    );
    expect(read(text)).toMatchObject({
      spans: [busy("2027-03-10T09:00", "2027-03-10T10:00"), busy("2027-03-11T08:00", "2027-03-11T09:00")],
      stats: { zoneGuessed: 0 },
    });
  });
});

// ── 9. The account's own bookings ────────────────────────────────────────────────────────────────────────────────────

describe("the account's own bookings", () => {
  it("drops events whose UID is one of the account's booking ids, in lower and upper case", () => {
    expect(startsOf(fixture("google"))).not.toContain(utc("2027-03-04T09:00"));
    expect(startsOf(fixture("outlook"))).not.toContain(utc("2027-03-16T08:00"));
    // Without the ids, both block.
    expect(startsOf(fixture("google"), { ownIds: new Set() })).toContain(utc("2027-03-04T09:00"));
    expect(startsOf(fixture("outlook"), { ownIds: new Set() })).toContain(utc("2027-03-16T08:00"));
  });

  it("drops the series and its overrides, with the UID trimmed", () => {
    const uid = " 0B7E0B7E-0000-4000-8000-000000000001 ";
    const text = calendar(
      veventWithUid(uid, "DTSTART:20270301T080000Z", "DTEND:20270301T090000Z", "RRULE:FREQ=DAILY;COUNT=3"),
      veventWithUid(
        uid,
        "RECURRENCE-ID:20270302T080000Z",
        "DTSTART:20270302T120000Z",
        "DTEND:20270302T130000Z",
      ),
    );
    expect(read(text)).toMatchObject({ spans: [], stats: { events: 2, skipped: 2 } });
  });
});

// ── 10. DURATION and lengths ─────────────────────────────────────────────────────────────────────────────────────────

describe("DURATION and lengths", () => {
  it("takes DURATION instead of DTEND (iCloud) and ignores a VALARM's own DURATION", () => {
    expect(spansOf(fixture("icloud"))).toContainEqual(busy("2027-04-02T12:00", "2027-04-02T13:30"));
  });

  it("adds days of a DURATION in wall time: P1D across the change to summer time is 23 hours", () => {
    expect(
      spansOf(calendar(vevent("DTSTART;TZID=Europe/Berlin:20270327T120000", "DURATION:P1DT30M"))),
    ).toEqual([busy("2027-03-27T11:00", "2027-03-28T10:30")]);
  });

  it("keeps the exact length of DTEND − DTSTART for every instance (RFC 5545 §3.8.5.3)", () => {
    // 01:30–03:30 Berlin is two hours; on the night summer time starts the instance still lasts two hours.
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270327T013000",
        "DTEND;TZID=Europe/Berlin:20270327T033000",
        "RRULE:FREQ=DAILY;COUNT=2",
      ),
    );
    expect(spansOf(text)).toEqual([
      busy("2027-03-27T00:30", "2027-03-27T02:30"),
      busy("2027-03-28T00:30", "2027-03-28T02:30"),
    ]);
  });

  it.each([
    ["no DTEND and no DURATION", ["DTSTART:20270302T100000Z"]],
    ["DTEND equal to DTSTART", ["DTSTART:20270302T100000Z", "DTEND:20270302T100000Z"]],
    ["DTEND before DTSTART", ["DTSTART:20270302T100000Z", "DTEND:20270302T090000Z"]],
    ["a negative DURATION", ["DTSTART:20270302T100000Z", "DURATION:-PT1H"]],
    ["no DTSTART", ["DTEND:20270302T100000Z"]],
    ["an impossible date", ["DTSTART:20270230T100000Z", "DTEND:20270230T110000Z"]],
    ["a broken DURATION", ["DTSTART:20270302T100000Z", "DURATION:PT"]],
  ])("skips a timed event with %s", (_name, props) => {
    const { spans, stats } = read(calendar(vevent(...props)));
    expect(spans).toEqual([]);
    expect(stats).toMatchObject({ events: 1, skipped: 1, instances: 0 });
  });

  it("ends every event by the year 9999, the last the database can store, and keeps the good one beside it", () => {
    const LAST = "9999-12-31T23:59:59.000Z";
    const good = vevent("DTSTART:20270302T100000Z", "DTEND:20270302T110000Z");
    const start = "DTSTART:20270310T100000Z";
    const berlin = "DTSTART;TZID=Europe/Berlin:20270310T110000";
    const odd: [string, string[]][] = [
      [
        "an event for ever, west of UTC",
        ["DTSTART;TZID=America/New_York:20270310T050000", "DTEND;TZID=America/New_York:99991231T235959"],
      ],
      ["a duration of 3 million days", [start, "DURATION:P3000000D"]],
      ["of more weeks than Date knows", [start, "DURATION:P99999999999W"]],
      ["the same in a zone", [berlin, "DURATION:P99999999999W"]],
      ["of more hours than Date knows", [start, "DURATION:PT99999999999H"]],
      ["of a number without an end", [berlin, `DURATION:P${"9".repeat(400)}D`]],
      // Each period follows its event's one second at once, so the two are one span.
      ["a period that long", [start, "DURATION:PT1S", "RDATE;VALUE=PERIOD:20270310T100001Z/P99999999999W"]],
      [
        "a period that long in a zone",
        [berlin, "DURATION:PT1S", "RDATE;TZID=Europe/Berlin:20270310T110001/P99999999999D"],
      ],
    ];
    for (const [name, props] of odd) {
      expect(spansOf(calendar(good, vevent(...props))), name).toEqual([
        busy("2027-03-02T10:00", "2027-03-02T11:00"),
        { start: utc("2027-03-10T10:00"), end: LAST, allDay: false },
      ]);
    }
  });
});

// ── 11. Unsupported RRULE parts ──────────────────────────────────────────────────────────────────────────────────────

describe("unsupported RRULE parts", () => {
  it("block only the first instance and are counted (iCloud's HOURLY)", () => {
    expect(read(fixture("icloud")).stats.unsupported).toBe(1);
    expect(startsOf(fixture("icloud")).filter((start) => start.startsWith("2027-04-07"))).toEqual([
      utc("2027-04-07T08:00"),
    ]);
  });

  it.each([
    "FREQ=HOURLY;COUNT=5",
    "FREQ=MINUTELY;INTERVAL=30;COUNT=5",
    "FREQ=SECONDLY;COUNT=5",
    "FREQ=YEARLY;BYWEEKNO=10;BYDAY=TU",
    "FREQ=YEARLY;BYYEARDAY=61,62",
    "FREQ=DAILY;BYHOUR=9,15",
    "FREQ=DAILY;BYMINUTE=0,30",
    "FREQ=DAILY;BYSECOND=0,30",
    "FREQ=YEARLY;BYMONTH=3;BYDAY=TU;BYSETPOS=1",
    "FREQ=WEEKLY;BYDAY=1TU",
    "FREQ=DAILY;X-NAME=1",
    "FREQ=DAILY;INTERVAL=0",
    "FREQ=MONTHLY;BYMONTHDAY=0",
    "INTERVAL=2",
  ])("RRULE:%s → the first instance only", (rule) => {
    const { spans, stats } = read(
      calendar(vevent("DTSTART:20270302T100000Z", "DTEND:20270302T101500Z", `RRULE:${rule}`)),
    );
    expect(spans).toEqual([busy("2027-03-02T10:00", "2027-03-02T10:15")]);
    expect(stats.unsupported).toBe(1);
  });
});

// ── 12.–13. Output: merged, sorted, nothing else, capped ─────────────────────────────────────────────────────────────

describe("output", () => {
  it("merges overlapping and touching spans, timed and all-day apart, sorted, with no field but start, end and allDay", () => {
    const text = calendar(
      vevent(
        "DTSTART:20270302T110000Z",
        "DTEND:20270302T120000Z",
        "SUMMARY:Third (touches the second)",
        "DESCRIPTION:secret",
      ),
      vevent("DTSTART:20270302T090000Z", "DTEND:20270302T100000Z", "SUMMARY:First"),
      vevent("DTSTART:20270302T093000Z", "DTEND:20270302T110000Z", "SUMMARY:Second (overlaps the first)"),
      vevent("DTSTART:20270302T130000Z", "DTEND:20270302T140000Z", "SUMMARY:Apart"),
      vevent("DTSTART;VALUE=DATE:20270302", "SUMMARY:All day, not merged with timed ones"),
      vevent("DTSTART;VALUE=DATE:20270303", "SUMMARY:The next day: touches the one before"),
    );
    const { spans } = read(text);
    expect(spans).toEqual([
      busy("2027-03-01T23:00", "2027-03-03T23:00", true),
      busy("2027-03-02T09:00", "2027-03-02T12:00"),
      busy("2027-03-02T13:00", "2027-03-02T14:00"),
    ]);
    for (const span of spans) expect(Object.keys(span).sort()).toEqual(["allDay", "end", "start"]);
    expect(JSON.stringify(spans)).not.toMatch(/secret|First|test-/);
  });

  it("keeps the earliest maxSpans spans and says it truncated", () => {
    const text = calendar(
      ...[5, 1, 4, 2, 3].map((day) =>
        vevent(`DTSTART:2027030${String(day)}T100000Z`, `DTEND:2027030${String(day)}T110000Z`),
      ),
    );
    const { spans, stats } = read(text, { maxSpans: 3 });
    expect(spans.map((span) => span.start)).toEqual([
      utc("2027-03-01T10:00"),
      utc("2027-03-02T10:00"),
      utc("2027-03-03T10:00"),
    ]);
    expect(stats.truncated).toBe(true);
    expect(read(text, { maxSpans: 5 }).stats.truncated).toBe(false);
  });

  it("caps at booking_limit('calendar_max_spans') by default: 5000", () => {
    expect(CALENDAR_DEFAULT_MAX_SPANS).toBe(5000);
    const days = Array.from(
      { length: 5001 },
      (_, index) => new Date(Date.UTC(2027, 2, 1) + index * 3_600_000),
    );
    const stamp = (at: Date) => at.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const text = calendar(
      ...days.map((at) =>
        vevent(`DTSTART:${stamp(at)}`, `DTEND:${stamp(new Date(at.getTime() + 1_800_000))}`),
      ),
    );
    const { spans, stats } = read(text, { windowTo: new Date("2028-01-01T00:00:00Z") });
    expect(spans).toHaveLength(5000);
    expect(stats.truncated).toBe(true);
  });
});

// ── 14. An 8 MiB file within the budget (EG16a) ──────────────────────────────────────────────────────────────────────

const MiB = 1_048_576;
const DAY_MS = 86_400_000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/**
 * About 8 MiB (just under 8,388,608 bytes) of calendar: 20,000 VEVENTs spread over 2024–2027 at quarter hours, a third
 * of them weekly for a year with two EXDATEs each, every one with a long DESCRIPTION folded at 75 octets.
 */
function eightMiB(): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  const local = (at: number) => {
    const date = new Date(at);
    return `${String(date.getUTCFullYear())}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00`;
  };
  const fold = (line: string) => {
    const parts = [line.slice(0, 75)];
    for (let index = 75; index < line.length; index += 74) parts.push(` ${line.slice(index, index + 74)}`);
    return parts;
  };
  const head = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Linkyo//Load test//EN",
    ...OFFSETS_ONLY("Europe/Berlin"),
  ];
  const event = (index: number, description: string[]) => {
    const day = Date.UTC(2024, 0, 1) + ((index * 7919) % 1461) * DAY_MS;
    const start = day + (7 * 60 + ((index * 37) % 48) * 15) * 60_000;
    const end = start + (45 + (index % 4) * 15) * 60_000;
    const lines = [
      "BEGIN:VEVENT",
      `UID:load-${pad(index, 5)}@example.org`,
      "DTSTAMP:20270101T000000Z",
      `DTSTART;TZID=Europe/Berlin:${local(start)}`,
      `DTEND;TZID=Europe/Berlin:${local(end)}`,
    ];
    if (index % 3 === 0) {
      const weekday = new Date(day).getUTCDay();
      lines.push(
        `RRULE:FREQ=WEEKLY;UNTIL=${local(day + 364 * DAY_MS + 86_340_000)}Z;BYDAY=${WEEKDAYS[weekday] ?? "MO"},${WEEKDAYS[(weekday + 2) % 7] ?? "WE"}`,
      );
      lines.push(`EXDATE;TZID=Europe/Berlin:${local(start + 7 * DAY_MS)},${local(start + 14 * DAY_MS)}`);
    }
    return [...lines, ...description, `SUMMARY:Load ${pad(index, 5)}`, "END:VEVENT"];
  };
  const description = (padding: number) => fold(`DESCRIPTION:Synthetic load event. ${"x".repeat(padding)}`);
  const size = (lines: string[]) => lines.reduce((sum, line) => sum + line.length + 2, 0);
  const fixed =
    size(head) +
    size(["END:VCALENDAR"]) +
    Array.from({ length: 20_000 }, (_, index) => size(event(index, []))).reduce((a, b) => a + b, 0);
  let padding = 0;
  while (fixed + 20_000 * size(description(padding + 1)) < 8 * MiB) padding += 1;
  const lines = [...head];
  const folded = description(padding);
  for (let index = 0; index < 20_000; index += 1) lines.push(...event(index, folded));
  lines.push("END:VCALENDAR");
  return lines.join(CRLF) + CRLF;
}

describe("an 8 MiB file (EG16a)", () => {
  const big = eightMiB();

  it("is about 8 MiB and just under the fetch cap", () => {
    expect(Buffer.byteLength(big)).toBeLessThan(8 * MiB);
    expect(Buffer.byteLength(big)).toBeGreaterThan(8 * MiB - 128 * 1024);
  });

  it(`is read within the default budget (${String(CALENDAR_PARSE_MS)} ms), with a sane result`, () => {
    // The time this process works on it, without what the machine gives to the other tests beside it meanwhile.
    const started = process.cpuUsage();
    const { spans, stats } = parseBusy(big, { zone: ZONE, ...WINDOW, ownIds: OWN, deadline: Number.POSITIVE_INFINITY });
    const { user, system } = process.cpuUsage(started);
    const elapsed = (user + system) / 1_000;
    console.warn(
      `ical-import: 8 MiB (${String(stats.events)} events, ${String(stats.instances)} instances, ${String(spans.length)} spans) read in ${elapsed.toFixed(0)} ms`,
    );
    expect(elapsed).toBeLessThan(CALENDAR_PARSE_MS);
    expect(stats.events).toBe(20_000);
    expect(stats.instances).toBeGreaterThan(1_000);
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(Date.parse(span.end)).toBeGreaterThan(Date.parse(span.start));
      expect(Date.parse(span.end)).toBeGreaterThan(WINDOW.windowFrom.getTime());
      expect(Date.parse(span.start)).toBeLessThan(WINDOW.windowTo.getTime());
    }
  });

  it("stops with parse_timeout when its deadline passes", () => {
    const thrown = thrownBy(() =>
      parseBusy(big, { zone: ZONE, ...WINDOW, ownIds: OWN, deadline: Date.now() + 1 }),
    );
    expect(thrown).toBeInstanceOf(CalendarParseError);
    expect((thrown as CalendarParseError).code).toBe("parse_timeout");
  });
});

describe("the deadline", () => {
  const small = calendar(
    vevent("DTSTART:20270302T100000Z", "DTEND:20270302T110000Z", "RRULE:FREQ=DAILY;COUNT=40"),
  );

  it("is now() + CALENDAR_PARSE_MS (3 s) by default, and only a time past it stops the parse", () => {
    expect(CALENDAR_PARSE_MS).toBe(3_000);
    const onTime = vi.fn<() => number>().mockReturnValueOnce(0).mockReturnValue(3_000);
    expect(read(small, { now: onTime }).spans).toHaveLength(40);
    const late = vi.fn<() => number>().mockReturnValueOnce(0).mockReturnValue(3_001);
    expect(() => read(small, { now: late })).toThrow(CalendarParseError);
  });

  it("is also watched while times are converted: a file of thousands of EXDATEs stops at its deadline", () => {
    const exdates = Array.from(
      { length: 5_000 },
      (_, index) =>
        `EXDATE;TZID=Europe/Berlin:2027${String(301 + (index % 28)).padStart(4, "0")}T${String(index % 24).padStart(2, "0")}${String(index % 60).padStart(2, "0")}00`,
    );
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:20270301T090000",
        "DTEND;TZID=Europe/Berlin:20270301T100000",
        "RRULE:FREQ=DAILY;COUNT=3",
        ...exdates,
      ),
    );
    let clock = 0;
    // Reading the 5,000 lines looks at the clock seven times; the conversions look at it every 1,000.
    expect(thrownBy(() => read(text, { now: () => (clock += 1), deadline: 8 }))).toMatchObject({
      code: "parse_timeout",
    });
    expect(read(text).spans.length).toBeGreaterThan(0);
  });

  it("is also watched while a series expands, not only while lines are read", () => {
    let clock = 0;
    const text = calendar(
      vevent(
        "DTSTART;TZID=Europe/Berlin:19900101T120000",
        "DTEND;TZID=Europe/Berlin:19900101T130000",
        "RRULE:FREQ=DAILY;COUNT=9000",
      ),
    );
    // Reading these few lines looks at the clock twice at most; the series' 9,000 steps look at it every 1,000.
    expect(thrownBy(() => read(text, { now: () => (clock += 1), deadline: 5 }))).toMatchObject({
      code: "parse_timeout",
    });
  });
});

// ── Files made to keep the parser busy (each shape once needed seconds to minutes, or hundreds of MB) ──────────────────

describe("a file made to take long", () => {
  const BUDGET = 1_000;
  /** How long parseBusy took on the real clock with a budget of 1 s (not 3: the tests wait for it), and what came of it. */
  const timed = (text: string) => {
    const started = performance.now();
    let outcome: ReturnType<typeof parseBusy> | string;
    try {
      outcome = parseBusy(text, { zone: ZONE, ...WINDOW, ownIds: OWN, deadline: Date.now() + BUDGET });
    } catch (error) {
      outcome = error instanceof CalendarParseError ? error.code : String(error);
    }
    return { elapsed: performance.now() - started, outcome };
  };
  /** Ends in time: with a result, or with parse_timeout, at most a second after its budget. */
  const inTime = (text: string) => {
    const { elapsed, outcome } = timed(text);
    expect(elapsed).toBeLessThan(BUDGET + 1_000);
    if (typeof outcome === "string") expect(outcome).toBe("parse_timeout");
    return outcome;
  };
  const many = <T>(length: number, make: (index: number) => T): T[] =>
    Array.from({ length }, (_, index) => make(index));
  const times = (length: number, from: number, step: number) =>
    many(length, (index) => new Date(from + index * step).toISOString().replace(/[-:]|\.000Z/g, ""));
  const slot = ["DTSTART:20270302T100000Z", "DTEND:20270302T110000Z"];
  const YEARS = many(200, (index) => `${String(1900 + index)}0601T000000`).join(",");

  it("TZIDs of thousands of path parts are read in the account's zone, at once", () => {
    const events = many(8, (index) =>
      vevent(`DTSTART;TZID=/${String(index)}${"/a".repeat(8_192)}:20270302T110000`, "DURATION:PT1H"),
    );
    expect(inTime(calendar(...events))).toMatchObject({
      spans: [busy("2027-03-02T10:00", "2027-03-02T11:00")],
      stats: { zoneGuessed: 8 },
    });
  });

  it("an X-LIC-LOCATION of thousands of path parts names no zone", () => {
    const zone = ["BEGIN:VTIMEZONE", "TZID:Odd", `X-LIC-LOCATION:${"/a".repeat(20_000)}`, "END:VTIMEZONE"];
    expect(inTime(calendar(zone, vevent("DTSTART;TZID=Odd:20270302T110000", "DURATION:PT1H")))).toMatchObject(
      { stats: { zoneGuessed: 1 } },
    );
  });

  it("40,000 events, each with a TZID of its own", () => {
    inTime(
      calendar(
        many(40_000, (index) =>
          vevent(`DTSTART;TZID=/a/${String(index)}/c/d:20270302T110000`, "DURATION:PT1H"),
        ).flat(),
      ),
    );
  });

  it("one zone in hundreds of spellings: a formatter is kept for the zone, not for each of them", () => {
    // lib/time/zoned.ts keeps a formatter (28 KB) for every name it is asked about, for as long as the server runs.
    const made = vi.spyOn(Intl, "DateTimeFormat");
    const name = "america/argentina/salta";
    const spelled = (index: number) =>
      Array.from(name, (char, at) => ((index >> at) & 1 ? char.toUpperCase() : char)).join("");
    const outcome = inTime(
      calendar(
        many(500, (index) =>
          vevent(`DTSTART;TZID=${spelled(index)}:20270302T070000`, "DURATION:PT1H"),
        ).flat(),
      ),
    );
    const kept = new Set(
      made.mock.calls
        .filter(([, options]) => options?.hourCycle === "h23")
        .map(([, options]) => options?.timeZone),
    );
    made.mockRestore();
    expect(outcome).toMatchObject({
      spans: [busy("2027-03-02T10:00", "2027-03-02T11:00")],
      stats: { zoneGuessed: 0 },
    });
    expect([...kept].filter((zone) => zone?.toLowerCase() === name).length).toBeLessThanOrEqual(1);
  });

  it("a VALUE and a TZID as long as a file, in front of a long list", () => {
    const list = "a,".repeat(100_000);
    for (const param of [`VALUE=${"x".repeat(2 * MiB)}`, `TZID="${" ".repeat(2 * MiB)}Odd"`])
      inTime(calendar(vevent(...slot, "RRULE:FREQ=DAILY", `EXDATE;${param}:${list}`)));
  });

  it("a BYDAY of 500,000 Tuesdays is one Tuesday, not gone through again in every week", () => {
    const weekly = (days: string) =>
      calendar(
        vevent(
          "DTSTART:20260106T100000Z",
          "DTEND:20260106T110000Z",
          `RRULE:FREQ=WEEKLY;COUNT=200;BYDAY=${days}`,
        ),
      );
    const { elapsed, outcome } = timed(weekly(many(500_000, () => "TU").join(",")));
    expect(outcome).toEqual(read(weekly("TU")));
    expect(elapsed).toBeLessThan(BUDGET + 1_000);
  });

  it("a VTIMEZONE of 200,000 RDATEs, asked about 200 years", () => {
    const zone = [
      "BEGIN:VTIMEZONE",
      "TZID:Odd",
      "BEGIN:STANDARD",
      "DTSTART:19000101T000000",
      "TZOFFSETFROM:+0100",
      "TZOFFSETTO:+0200",
      `RDATE:${times(200_000, Date.UTC(1900, 0, 2), 8 * 3_600_000).join(",")}`,
      "END:STANDARD",
      "END:VTIMEZONE",
    ];
    inTime(calendar(zone, vevent(...slot, "RRULE:FREQ=DAILY;COUNT=2", `EXDATE;TZID=Odd:${YEARS}`)));
  });

  it("150,000 components inside each other, then as many ENDs of what was never open", () => {
    const name = "X".repeat(20);
    inTime(
      calendar(
        many(150_000, () => `BEGIN:${name}A`),
        many(150_000, () => `END:${name}B`),
      ),
    );
  });

  it("looks at the clock once for every event, however little there is to read", () => {
    let clock = 0;
    const text = calendar(many(200, () => vevent("DTSTART:20270302T100000Z", "DURATION:PT1H")).flat());
    expect(thrownBy(() => read(text, { now: () => (clock += 1), deadline: 100 }))).toMatchObject({
      code: "parse_timeout",
    });
  });

  it("keeps an event of 150,000 single dates: a long list is never too long to add", () => {
    const text = calendar(
      vevent(
        "DTSTART:20270301T000000Z",
        "DURATION:PT1S",
        `RDATE:${times(150_000, Date.UTC(2027, 2, 1), 1_000)
          .map((time) => `${time}Z`)
          .join(",")}`,
      ),
    );
    const { spans, stats } = read(text);
    expect(stats).toMatchObject({ instances: 150_000, skipped: 0 });
    expect(spans).toEqual([
      { start: "2027-03-01T00:00:00.000Z", end: "2027-03-02T17:40:00.000Z", allDay: false },
    ]);
  });

  it("merges as it reads: a million instances of the same hours are those hours", () => {
    const series = ["DTSTART:20260101T100000Z", "DTEND:20260101T110000Z", "RRULE:FREQ=DAILY"];
    const one = read(calendar(vevent(...series)));
    const { spans, stats } = read(calendar(many(11_000, () => vevent(...series)).flat()));
    expect(spans).toEqual(one.spans);
    expect(stats.instances).toBe(11_000 * one.stats.instances);
    expect(stats.instances).toBeGreaterThan(1_000_000);
  });

  it("says parse_timeout for more busy times apart from each other than anybody has", () => {
    const daily = many(8_000, (index) =>
      vevent(
        `DTSTART:${times(1, Date.UTC(2027, 1, 1) + index * 10_000, 0).join("")}Z`,
        "DURATION:PT1S",
        "RRULE:FREQ=DAILY",
      ),
    );
    // The clock stands still: it is the number (8,000 a day) that ends it.
    expect(thrownBy(() => read(calendar(daily.flat())))).toMatchObject({ code: "parse_timeout" });
  });
});

// ── 15. Not a calendar ───────────────────────────────────────────────────────────────────────────────────────────────

describe("not a calendar", () => {
  it.each([
    [
      "an HTML page",
      "<!doctype html>\n<html><head><title>Not found</title></head><body><p>Sorry.</p></body></html>\n",
    ],
    ["an empty answer", ""],
    ["JSON", '{"events":[]}'],
    [
      "a VEVENT before any VCALENDAR",
      [
        "BEGIN:VEVENT",
        "DTSTART:20270302T100000Z",
        "DTEND:20270302T110000Z",
        "END:VEVENT",
        "BEGIN:VCALENDAR",
        "END:VCALENDAR",
      ].join(CRLF),
    ],
  ])("%s → CalendarParseError not_calendar", (_name, text) => {
    const thrown = thrownBy(() => read(text));
    expect(thrown).toBeInstanceOf(CalendarParseError);
    expect(thrown).toMatchObject({ code: "not_calendar", name: "CalendarParseError" });
  });

  it("reads a calendar without events as no busy time", () => {
    expect(read(calendar())).toEqual({
      spans: [],
      stats: { events: 0, instances: 0, skipped: 0, unsupported: 0, zoneGuessed: 0, truncated: false },
    });
  });
});

describe("a file cut off in the middle", () => {
  const whole = calendar(
    vevent("DTSTART:20270302T100000Z", "DTEND:20270302T110000Z"),
    vevent("DTSTART:20270303T100000Z", "DTEND:20270303T110000Z"),
  ).trimEnd();

  it("is incomplete wherever the cut is, never a shorter list of busy times", () => {
    const cuts = [
      "BEGIN:VCALENDAR".length,
      whole.indexOf("BEGIN:VEVENT"),
      whole.indexOf("DTEND"),
      whole.lastIndexOf("BEGIN:VEVENT"),
      whole.lastIndexOf("END:VCALENDAR"),
      whole.length - 1,
    ];
    for (const cut of cuts) {
      const thrown = thrownBy(() => read(whole.slice(0, cut)));
      expect(thrown, String(cut)).toBeInstanceOf(CalendarParseError);
      expect(thrown, String(cut)).toMatchObject({ code: "incomplete" });
    }
    // A second calendar in the file, cut: the first alone is not all of it.
    expect(thrownBy(() => read(`${whole}${CRLF}BEGIN:VCALENDAR${CRLF}`))).toMatchObject({
      code: "incomplete",
    });
  });

  it("is whole with END:VCALENDAR as its last characters: the line end after it may be missing", () => {
    expect(spansOf(whole)).toHaveLength(2);
  });
});

// ── 16. The window ───────────────────────────────────────────────────────────────────────────────────────────────────

describe("the window", () => {
  it("leaves out events wholly before or after it, and keeps spans crossing its edges whole", () => {
    const text = calendar(
      vevent(
        "DTSTART:20270228T060000Z",
        "DTEND:20270228T080000Z",
        "SUMMARY:Ends exactly at the window's start",
      ),
      vevent("DTSTART:20270228T073000Z", "DTEND:20270228T090000Z", "SUMMARY:Crosses the start"),
      vevent("DTSTART:20270531T230000Z", "DTEND:20270601T010000Z", "SUMMARY:Crosses the end"),
      vevent(
        "DTSTART:20270601T000000Z",
        "DTEND:20270601T010000Z",
        "SUMMARY:Starts exactly at the window's end",
      ),
      vevent("DTSTART:20260101T000000Z", "DTEND:20260101T010000Z", "SUMMARY:Long before"),
      vevent("DTSTART:20280101T000000Z", "DTEND:20280101T010000Z", "SUMMARY:Long after"),
    );
    expect(spansOf(text)).toEqual([
      busy("2027-02-28T07:30", "2027-02-28T09:00"),
      busy("2027-05-31T23:00", "2027-06-01T01:00"),
    ]);
  });

  it("keeps a long event that began before the window, and a series instance that crosses its start", () => {
    const long = calendar(
      vevent("DTSTART:20270220T000000Z", "DTEND:20270310T000000Z", "SUMMARY:Three weeks away"),
    );
    expect(spansOf(long)).toEqual([busy("2027-02-20T00:00", "2027-03-10T00:00")]);
    // 2027-01-01 is a Friday: DTSTART is the first instance, then Sundays; 2027-02-28 07:00–09:00Z crosses 08:00Z.
    const sundays = calendar(
      vevent(
        "DTSTART:20270101T070000Z",
        "DTEND:20270101T090000Z",
        "RRULE:FREQ=WEEKLY;BYDAY=SU",
        "SUMMARY:Sunday mornings",
      ),
    );
    expect(spansOf(sundays, { windowTo: new Date("2027-03-01T00:00:00Z") })).toEqual([
      busy("2027-02-28T07:00", "2027-02-28T09:00"),
    ]);
  });
});

// ── Reading lines: tolerant, and only what counts ───────────────────────────────────────────────────────────────────

describe("reading lines", () => {
  const one = [busy("2027-03-02T10:00", "2027-03-02T11:00")];

  it("strips a BOM and takes CR-only line ends", () => {
    const text = `\uFEFF${calendar(vevent("DTSTART:20270302T100000Z", "DTEND:20270302T110000Z")).replaceAll(CRLF, "\r")}`;
    expect(spansOf(text)).toEqual(one);
  });

  it("reads property names in any case and unfolds lines continued with a space or a tab, parameters included", () => {
    const text = calendar([
      "begin:vevent",
      "uid:folded@example.org",
      "dtstart;tzid=W. Europe",
      "  Standard Time:20270302T110000",
      "DtEnd;TZID=W. Europe Standard Time:2027030",
      "\t2T120000",
      "end:vevent",
    ]);
    expect(spansOf(text)).toEqual(one);
  });

  it("ignores VTODO, VJOURNAL, VFREEBUSY and a VEVENT nested in another component", () => {
    const text = calendar(
      [
        "BEGIN:VTODO",
        "UID:todo@example.org",
        "DTSTART:20270303T100000Z",
        "DUE:20270303T110000Z",
        "END:VTODO",
      ],
      ["BEGIN:VJOURNAL", "UID:journal@example.org", "DTSTART:20270304T100000Z", "END:VJOURNAL"],
      [
        "BEGIN:VFREEBUSY",
        "UID:fb@example.org",
        "FREEBUSY:20270305T100000Z/20270305T110000Z",
        "END:VFREEBUSY",
      ],
      [
        "BEGIN:X-WRAPPER",
        "BEGIN:VEVENT",
        "UID:nested@example.org",
        "DTSTART:20270306T100000Z",
        "DTEND:20270306T110000Z",
        "END:VEVENT",
        "END:X-WRAPPER",
      ],
      vevent("DTSTART:20270302T100000Z", "DTEND:20270302T110000Z"),
    );
    expect(read(text)).toMatchObject({ spans: one, stats: { events: 1 } });
  });

  it("ignores everything inside a VALARM, and a VEVENT the file never closes", () => {
    const text = [
      "BEGIN:VCALENDAR",
      ...vevent(
        "DTSTART:20270302T100000Z",
        "BEGIN:VALARM",
        "DTEND:20270302T180000Z",
        "DURATION:PT8H",
        "TRIGGER:-PT5M",
        "END:VALARM",
        "DTEND:20270302T110000Z",
      ),
      "BEGIN:VEVENT",
      "UID:unclosed@example.org",
      "DTSTART:20270303T100000Z",
      "DTEND:20270303T110000Z",
      "END:VCALENDAR",
    ].join(CRLF);
    expect(spansOf(text)).toEqual(one);
  });

  it("skips an event with a date before the year 100, and an override or EXDATE with one does not stop the rest", () => {
    const uid = "early@example.org";
    const text = calendar(
      vevent("DTSTART:00500302T100000Z", "DTEND:00500302T110000Z"),
      veventWithUid(
        uid,
        "DTSTART;TZID=Europe/Berlin:20270302T110000",
        "DTEND;TZID=Europe/Berlin:20270302T120000",
        "EXDATE;TZID=Europe/Berlin:00500302T110000",
      ),
      veventWithUid(
        uid,
        "RECURRENCE-ID;TZID=Europe/Berlin:00500302T110000",
        "DTSTART:20270303T100000Z",
        "DTEND:20270303T110000Z",
      ),
    );
    const { spans, stats } = read(text);
    expect(spans).toEqual([
      busy("2027-03-02T10:00", "2027-03-02T11:00"),
      busy("2027-03-03T10:00", "2027-03-03T11:00"),
    ]);
    expect(stats).toMatchObject({ events: 3, skipped: 1 });
  });

  it("refuses an account zone that is not one", () => {
    expect(() => read(calendar(), { zone: "Mars/Olympus" })).toThrow(RangeError);
    expect(() => read(calendar(), { zone: "+01:00" })).toThrow(RangeError);
  });
});
