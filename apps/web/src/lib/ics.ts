/**
 * iCalendar files (RFC 5545), written by hand: the booking invite and the subscription feed of ADR 0110 §13
 * (`features/bookings/server/feed.ts`) and the live reminder (`features/directions/poster/live-time.ts`). Pure and
 * small, so a creator page's island can carry it.
 *
 * - Every line ends with CRLF and is folded at 75 octets; a fold never splits a UTF-8 character.
 * - Text values escape `\`, `;`, `,` and line breaks; every other control character is stripped, so a name holding
 *   `\r\nATTENDEE:` stays text and never becomes a property. Parameter values (a `CN`) lose their line breaks and
 *   double quotes and are always quoted. Addresses are checked, never repaired: one holding a control character is
 *   refused.
 * - `parseCalendar` reads a file back (unfolding, parameters, nesting), for tests and for reading creators' own
 *   calendars later.
 */

/** PUBLISH: a calendar to subscribe to, which asks nobody to answer. */
export type IcsMethod = "REQUEST" | "CANCEL" | "PUBLISH";
export type IcsStatus = "CONFIRMED" | "TENTATIVE" | "CANCELLED";

export interface IcsPerson {
  /** Shown as the `CN` parameter. */
  name?: string | undefined;
  email: string;
}

export interface IcsEvent {
  uid: string;
  /** DTSTAMP: when this copy of the event was written. */
  stamp: Date;
  start: Date;
  /** DTEND, or `duration` (one of the two). */
  end?: Date | undefined;
  /** An RFC 5545 duration, e.g. "PT1H". */
  duration?: string | undefined;
  sequence?: number | undefined;
  status?: IcsStatus | undefined;
  summary: string;
  location?: string | undefined;
  /** A URI value: kept as given (control characters and spaces aside), never escaped as text. */
  url?: string | undefined;
  description?: string | undefined;
  organizer?: IcsPerson | undefined;
  /** `ATTENDEE;PARTSTAT=ACCEPTED;RSVP=FALSE`, one line each. */
  attendees?: readonly IcsPerson[] | undefined;
  /** A display alarm: `trigger` is a duration relative to the start, e.g. "-PT1H". */
  alarm?: { trigger: string; description: string } | undefined;
}

export interface IcsCalendar {
  prodId: string;
  /** `CALSCALE:GREGORIAN`, for a calendar others subscribe to. */
  calscale?: true | undefined;
  method?: IcsMethod | undefined;
  /** The name a subscriber's calendar app shows (`X-WR-CALNAME`). */
  name?: string | undefined;
  /** How long a copy is good for, a duration such as "PT1H": `REFRESH-INTERVAL` (RFC 7986) and Outlook's `X-PUBLISHED-TTL`. */
  refresh?: string | undefined;
  events: readonly IcsEvent[];
}

const CRLF = "\r\n";
const MAX_OCTETS = 75;
// C0 controls, DEL and C1 controls (line breaks are handled before this runs).
// eslint-disable-next-line no-control-regex -- stripping control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
const DURATION = /^[+-]?P(?:\d+W|(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// No whitespace, no character an address cannot hold unquoted, and no control character (C0, DEL, C1).
// eslint-disable-next-line no-control-regex -- refusing control characters is the point.
const EMAIL = /^[^\s@<>"(),;:\\[\]\u0000-\u001f\u007f-\u009f]+@[^\s@<>"(),;:\\[\]\u0000-\u001f\u007f-\u009f]+\.[^\s@<>"(),;:\\[\]\u0000-\u001f\u007f-\u009f]+$/;

/** A TEXT value (RFC 5545 §3.3.11): backslash, semicolon, comma and line breaks escaped, other control characters gone. */
export function escapeText(text: string): string {
  return text
    .replace(/[\\;,]/g, (char) => `\\${char}`)
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(CONTROL, "");
}

/** The text a TEXT value stands for. */
export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, char: string) => (char === "n" || char === "N" ? "\n" : char));
}

/** A parameter value: no line break, no control character, no double quote (it cannot be escaped), always quoted. */
function paramValue(text: string): string {
  return `"${text.replace(/\r\n|\r|\n/g, " ").replace(CONTROL, "").replaceAll('"', "")}"`;
}

/** A URI value: control characters and whitespace removed, nothing escaped. */
function uriValue(text: string): string {
  return text.replace(CONTROL, "").replace(/\s/g, "");
}

function mailto(person: IcsPerson, role: string): string {
  const email = person.email.trim();
  if (!EMAIL.test(email)) throw new Error(`ics: the ${role} needs an e-mail address`);
  return `mailto:${email}`;
}

/** 20270310T090000Z */
function utc(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new Error("ics: not a date");
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** One content line folded at 75 octets (RFC 5545 §3.1): continuation lines start with a space, characters stay whole. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= MAX_OCTETS) return line;
  const pieces: string[] = [];
  let piece = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > MAX_OCTETS) {
      pieces.push(piece);
      piece = " ";
      octets = 1;
    }
    piece += char;
    octets += size;
  }
  pieces.push(piece);
  return pieces.join(CRLF);
}

function personLine(name: "ORGANIZER" | "ATTENDEE", person: IcsPerson, extra = ""): string {
  const cn = person.name?.trim() ? `;CN=${paramValue(person.name.trim())}` : "";
  return `${name}${cn}${extra}:${mailto(person, name.toLowerCase())}`;
}

function eventLines(event: IcsEvent): string[] {
  const uid = event.uid.replace(CONTROL, "");
  if (uid === "" || /\s/.test(uid)) throw new Error("ics: the UID is empty or holds whitespace");
  if ((event.end === undefined) === (event.duration === undefined)) throw new Error("ics: an event needs an end or a duration");
  if (event.duration !== undefined && !DURATION.test(event.duration)) throw new Error("ics: not a duration");
  if (event.end !== undefined && event.end.getTime() <= event.start.getTime()) throw new Error("ics: the end must come after the start");
  if (event.sequence !== undefined && !(Number.isInteger(event.sequence) && event.sequence >= 0)) throw new Error("ics: the sequence must be a whole number ≥ 0");
  const lines = ["BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${utc(event.stamp)}`, `DTSTART:${utc(event.start)}`];
  lines.push(event.end !== undefined ? `DTEND:${utc(event.end)}` : `DURATION:${event.duration ?? ""}`);
  if (event.sequence !== undefined) lines.push(`SEQUENCE:${String(event.sequence)}`);
  if (event.status) lines.push(`STATUS:${event.status}`);
  lines.push(`SUMMARY:${escapeText(event.summary)}`);
  if (event.location !== undefined) lines.push(`LOCATION:${escapeText(event.location)}`);
  if (event.url !== undefined) lines.push(`URL:${uriValue(event.url)}`);
  if (event.description !== undefined) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
  if (event.organizer) lines.push(personLine("ORGANIZER", event.organizer));
  for (const attendee of event.attendees ?? []) lines.push(personLine("ATTENDEE", attendee, ";PARTSTAT=ACCEPTED;RSVP=FALSE"));
  if (event.alarm) {
    if (!DURATION.test(event.alarm.trigger)) throw new Error("ics: the alarm's trigger is not a duration");
    lines.push("BEGIN:VALARM", `TRIGGER:${event.alarm.trigger}`, "ACTION:DISPLAY", `DESCRIPTION:${escapeText(event.alarm.description)}`, "END:VALARM");
  }
  lines.push("END:VEVENT");
  return lines;
}

/**
 * RFC 5545 §3.6: a calendar holds at least one component, and a subscription may have no event yet. UTC as a time zone
 * shows nothing, and it never changes, so a feed's ETag holds.
 */
const EMPTY = [
  "BEGIN:VTIMEZONE",
  "TZID:Etc/UTC",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0000",
  "TZOFFSETTO:+0000",
  "END:STANDARD",
  "END:VTIMEZONE",
] as const;

/** A whole calendar file: every line folded, each ending with CRLF. */
export function buildCalendar(calendar: IcsCalendar): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:${escapeText(calendar.prodId)}`];
  if (calendar.calscale) lines.push("CALSCALE:GREGORIAN");
  if (calendar.method) lines.push(`METHOD:${calendar.method}`);
  if (calendar.name !== undefined) lines.push(`X-WR-CALNAME:${escapeText(calendar.name)}`);
  if (calendar.refresh !== undefined) {
    if (!DURATION.test(calendar.refresh) || !/^P.*\d/.test(calendar.refresh)) throw new Error("ics: the refresh time is not a duration");
    lines.push(`REFRESH-INTERVAL;VALUE=DURATION:${calendar.refresh}`, `X-PUBLISHED-TTL:${calendar.refresh}`);
  }
  for (const event of calendar.events) lines.push(...eventLines(event));
  if (calendar.events.length === 0) lines.push(...EMPTY);
  lines.push("END:VCALENDAR");
  return lines.map((line) => `${foldLine(line)}${CRLF}`).join("");
}

export interface BookingInviteInput {
  /** REQUEST on create and on every change, CANCEL on cancel. */
  method: Exclude<IcsMethod, "PUBLISH">;
  /** The booking's id: a bare UUID, no host (nothing from the site's address, so a domain change never duplicates it). */
  uid: string;
  /** `bookings.sequence`: higher on every change. */
  sequence: number;
  stamp: Date;
  start: Date;
  end: Date;
  summary: string;
  location?: string | undefined;
  description?: string | undefined;
  /** The booking sender (BOOKING_EMAIL_FROM), named "<Name> über Linkyo" by the caller in the reader's language. */
  organizer: IcsPerson;
  /** This copy's one recipient: the visitor in the visitor's copy, the creator's notification address in theirs. */
  attendee: IcsPerson;
}

/** The invite one person gets for a booking (ADR 0110 §13): times in UTC, the alarm an hour before. */
export function bookingInvite(input: BookingInviteInput): string {
  if (!UUID.test(input.uid)) throw new Error("ics: a booking's UID is its bare UUID");
  if (!(Number.isInteger(input.sequence) && input.sequence >= 0)) throw new Error("ics: the sequence must be a whole number ≥ 0");
  if (input.end.getTime() <= input.start.getTime()) throw new Error("ics: the end must come after the start");
  return buildCalendar({
    prodId: "-//Linkyo//Bookings//EN",
    method: input.method,
    events: [
      {
        uid: input.uid.toLowerCase(),
        stamp: input.stamp,
        start: input.start,
        end: input.end,
        sequence: input.sequence,
        status: input.method === "CANCEL" ? "CANCELLED" : "CONFIRMED",
        summary: input.summary,
        location: input.location,
        description: input.description,
        organizer: input.organizer,
        attendees: [input.attendee],
        alarm: { trigger: "-PT1H", description: input.summary },
      },
    ],
  });
}

export interface IcsProperty {
  name: string;
  params: Record<string, string>;
  /** The raw value (text values still escaped: `unescapeText`). */
  value: string;
}

export interface IcsComponent {
  name: string;
  properties: IcsProperty[];
  components: IcsComponent[];
}

function parseLine(line: string): IcsProperty {
  let at = 0;
  const nameEnd = line.search(/[;:]/);
  if (nameEnd <= 0) throw new Error(`ics: not a content line: ${line.slice(0, 40)}`);
  const name = line.slice(0, nameEnd).toUpperCase();
  at = nameEnd;
  const params: Record<string, string> = {};
  while (line[at] === ";") {
    const equals = line.indexOf("=", at);
    if (equals < 0) throw new Error("ics: a parameter without a value");
    const key = line.slice(at + 1, equals).toUpperCase();
    at = equals + 1;
    let value = "";
    if (line[at] === '"') {
      const close = line.indexOf('"', at + 1);
      if (close < 0) throw new Error("ics: an unclosed quote");
      value = line.slice(at + 1, close);
      at = close + 1;
    } else {
      const end = line.slice(at).search(/[;:]/);
      if (end < 0) throw new Error("ics: a line without a value");
      value = line.slice(at, at + end);
      at += end;
    }
    params[key] = value;
  }
  if (line[at] !== ":") throw new Error("ics: a line without a value");
  return { name, params, value: line.slice(at + 1) };
}

/** Reads a calendar file: unfolds its lines, then nests BEGIN/END. Returns the outermost component. */
export function parseCalendar(text: string): IcsComponent {
  const lines = text
    .replace(/\r\n[ \t]/g, "")
    .split(/\r\n/)
    .filter((line) => line !== "");
  const root: IcsComponent = { name: "", properties: [], components: [] };
  const stack: IcsComponent[] = [root];
  for (const line of lines) {
    const property = parseLine(line);
    const current = stack[stack.length - 1] ?? root;
    if (property.name === "BEGIN") {
      const child: IcsComponent = { name: property.value.toUpperCase(), properties: [], components: [] };
      current.components.push(child);
      stack.push(child);
    } else if (property.name === "END") {
      if (stack.length <= 1 || current.name !== property.value.toUpperCase()) throw new Error(`ics: END:${property.value} does not close ${current.name}`);
      stack.pop();
    } else {
      current.properties.push(property);
    }
  }
  const calendar = root.components[0];
  if (stack.length !== 1 || !calendar) throw new Error("ics: an unclosed component");
  return calendar;
}
