# Busy-calendar fixtures (SYNTHETIC)

These three files are **synthetic**. We wrote them by hand for `server/ical-import.test.ts`. They imitate the export
style of each provider, as the providers document it and as calendar files commonly look. They are **not** exports.
They hold no real person's data: the names are made up and the only addresses are `example.org`.

**PROGRAMME B7 item 5 stays open (owner item): replace these with real exports from throwaway Google, Outlook and
iCloud calendars made by a person on the team; keep the file names' provider part and drop `.synthetic`.** Until then,
synthetic files may differ from real exports in ways these tests cannot see (`docs/PROGRAMME.md`, B7 risks).

## What the tests use

- The account's zone is `Europe/Berlin`.
- "Now" is `2027-03-01T08:00:00Z`.
- The window is `[2027-02-28T08:00Z, 2027-06-01T00:00Z)`. Summer time starts in it on 2027-03-28, so a 09:00 Berlin
  instance moves from 08:00Z to 07:00Z.
- The account's own booking ids (`ownIds`) are `0b7e0b7e-0000-4000-8000-000000000001` and
  `0b7e0b7e-0000-4000-8000-000000000002`.

The expected spans of each file are written out in the test.

## `google.synthetic.ics`

The Google Calendar layout: `PRODID:-//Google Inc//Google Calendar 70.9054//EN`, `X-WR-CALNAME`, `X-WR-TIMEZONE`, a
`VTIMEZONE` for `Europe/Berlin` with `X-LIC-LOCATION`, CRLF line ends, and lines folded at 75 octets (never inside a
multi-byte character).

| Feature | Event |
|---|---|
| Weekly `RRULE` (`BYDAY=MO,WE`, `WKST=MO`, `UNTIL` in UTC) across the summer-time change | Rückenkurs |
| `EXDATE;TZID=…` | 2027-03-10 is left out |
| Moved instance (`RECURRENCE-ID`, new times) | 2027-03-17 09:00 moves to 2027-03-18 14:00 |
| Cancelled instance (override with `STATUS:CANCELLED`) | 2027-03-24 |
| `VALARM` inside an event (ignored) | Rückenkurs |
| All-day `VALUE=DATE` over three days | Fortbildung |
| `TRANSP:TRANSPARENT` | Mittagspause |
| The account's own booking (UID `…0001`, lower case) | Massage 60 Min. |
| UTC (`Z`) times | Steuerberatung |
| One event before and one after the window | Vor / Nach dem Fenster |

## `outlook.synthetic.ics`

The Exchange layout: `PRODID:Microsoft Exchange Server 2010`, Windows zone names (`TZID:W. Europe Standard Time`) with
their `VTIMEZONE` (STANDARD/DAYLIGHT `RRULE`s from 1601), `SUMMARY;LANGUAGE=de-DE`, the `X-MICROSOFT-CDO-*`
properties, long hex UIDs and CRLF line ends.

| Feature | Event |
|---|---|
| Monthly `BYDAY=2TU` with `COUNT=5` | Teamrunde |
| `EXDATE;TZID=W. Europe Standard Time` | 2027-04-13 is left out |
| Monthly `BYMONTHDAY=-1` (the last day) with `COUNT=4` | Monatsabschluss |
| Moved instance (`RECURRENCE-ID`, `X-MICROSOFT-CDO-INSTTYPE:3`) | 2027-04-30 16:00 moves to 2027-04-29 08:00 |
| All-day, `X-MICROSOFT-CDO-ALLDAYEVENT:TRUE`, busy status `OOF` (busy) | Urlaub |
| Free: `X-MICROSOFT-CDO-BUSYSTATUS:FREE` and `TRANSP:TRANSPARENT` | Kaffee |
| Tentative: `X-MICROSOFT-CDO-BUSYSTATUS:TENTATIVE` (busy) | Lieferantentermin |
| The account's own booking (UID `…0002`, upper case) | Massage 30 Min. |
| Cancelled meeting (`STATUS:CANCELLED`) | Jahresgespräch |

The tests also read this file with the Windows name swapped for `Europe/Berlin` (same spans) and for an unknown name
(`Customized Time Zone`), which then resolves through the file's own `VTIMEZONE` rules (same spans again).

## `icloud.synthetic.ics`

The iCloud and macOS Calendar layout: `PRODID:-//Apple Inc.//macOS 14.0//EN`, **LF-only** line ends, upper-case UUID
UIDs, `X-APPLE-*` properties, Apple's `VTIMEZONE` style (rules starting in 1981 and 1996, `TZNAME:MESZ`/`MEZ`).

| Feature | Event |
|---|---|
| A `VTIMEZONE` for `America/New_York` and an event in it | Call mit der Agentur |
| Floating time (no `TZID`, no `Z`): read in the account's zone | Chorprobe |
| Daily `RRULE` with `COUNT=5`, plus an `RDATE` and an `EXDATE` | Morgenlauf |
| Moved instance (`RECURRENCE-ID`) | 2027-03-25 07:00 moves to 08:00 |
| `DURATION:PT90M` instead of `DTEND`; a `VALARM` whose own `DURATION` is ignored; a folded line | Zahnarzt |
| `RRULE:FREQ=HOURLY` (not supported: the first instance only, counted) | Medikament |
| Quoted `TZID="Europe/Berlin"` | Bank |
| `TRANSP:TRANSPARENT` | Mittag |
| `STATUS:CANCELLED` | Friseur |
| All-day `VALUE=DATE` | Feiertag |

## What the parser does not read (on purpose)

- `VFREEBUSY`, `VTODO` and `VJOURNAL` components are ignored; only `VEVENT`s directly inside `VCALENDAR` count, and
  nothing inside a `VALARM`.
- `RECURRENCE-ID;RANGE=THISANDFUTURE` is treated as a single moved instance, not as a change to every later one.
- `RRULE` parts outside the subset (`FREQ=HOURLY`, `MINUTELY` or `SECONDLY`, `BYWEEKNO`, `BYYEARDAY`, `BYHOUR`,
  `BYMINUTE`, `BYSECOND`, `BYSETPOS` other than with a monthly `BYDAY`, unknown parts): only the `DTSTART` instance
  blocks, and the event is counted in `stats.unsupported`. Under-blocking is possible; the count is logged.
- `X-WR-TIMEZONE` is not used: floating times and all-day dates are read in the account's zone.
- An attendee's answer (`PARTSTAT=DECLINED`) is not read: a declined invitation still in the calendar blocks unless it
  is transparent or cancelled.
