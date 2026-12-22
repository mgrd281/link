import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { handle } from "../../../../e2e/mocks/calendar.handler.mjs";

import { calendarFetcher, readCalendar, type CalendarRead } from "./calendar-fetch";

/**
 * The calendars' local stand-in the real-mode e2e suite uses (e2e/mocks/calendar.handler.mjs), read as the server reads
 * a creator's calendar there: through `calendarFetcher` with its test port and `readCalendar`. Each name has a state of
 * its own, so the tests here take a fresh name each. Nothing leaves the machine.
 */

let server: Server;
let origin = "";
let fetcher: ReturnType<typeof calendarFetcher>;

beforeAll(async () => {
  server = createServer((req, res) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  origin = `http://127.0.0.1:${String(port)}`;
  fetcher = calendarFetcher({ BOOKING_CALENDAR_TEST_PORT: String(port) });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const EVENT = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:a",
  "DTSTART:20270310T090000Z",
  "DTEND:20270310T100000Z",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

const put = (name: string, body: string) => fetch(`${origin}/c/${name}.ics`, { method: "PUT", body });
const mode = (name: string, body: unknown) =>
  fetch(`${origin}/mode/${name}`, { method: "POST", body: JSON.stringify(body) });
const counted = async (name: string) =>
  (await (await fetch(`${origin}/count/${name}`)).json()) as { count: number; notModified: number };

const read = (name: string, etag: string | null = null): Promise<CalendarRead> =>
  readCalendar(fetcher, {
    url: `https://cal-x.example.org/c/${name}.ics`,
    etag,
    lastModified: null,
    zone: "Europe/Berlin",
    windowFrom: new Date("2027-02-28T08:00:00Z"),
    windowTo: new Date("2027-06-01T00:00:00Z"),
    ownIds: new Set(),
  });

describe("the calendars' stand-in", () => {
  it("serves the three provider files and nothing for a name nobody gave it", async () => {
    for (const name of ["google", "outlook", "icloud"]) {
      const found = await read(name);
      expect(found.kind, name).toBe("ok");
    }
    expect(await read("nobody")).toEqual({ kind: "failed", code: "gone", permanent: true });
    expect((await fetch(`${origin}/c/..%2Fgoogle.ics`)).status).toBe(404);
  });

  it("serves the calendar a test put under a name, with an ETag and a 304 while it stays the same", async () => {
    expect((await put("own", EVENT)).status).toBe(200);
    const first = await read("own");
    expect(first).toMatchObject({ kind: "ok", spans: [{ start: "2027-03-10T09:00:00.000Z" }] });
    const etag = first.kind === "ok" ? first.etag : null;
    expect(etag).toMatch(/^"[0-9a-f]+"$/);
    expect(await read("own", etag)).toEqual({ kind: "notModified" });
    expect(await counted("own")).toEqual({ count: 2, notModified: 1 });
    await put("own", EVENT.replace("T090000Z", "T093000Z"));
    expect(await read("own", etag)).toMatchObject({
      kind: "ok",
      spans: [{ start: "2027-03-10T09:30:00.000Z" }],
    });
  });

  it("fails and recovers as told, one name at a time, and forgets a name on reset", async () => {
    await put("ill", EVENT);
    await put("well", EVENT);
    expect((await mode("ill", { status: 500 })).status).toBe(200);
    expect(await read("ill")).toEqual({ kind: "failed", code: "http_error", permanent: false });
    expect(await read("well")).toMatchObject({ kind: "ok" });
    await mode("ill", { status: 404 });
    expect(await read("ill")).toEqual({ kind: "failed", code: "gone", permanent: true });
    await mode("ill", { status: 200 });
    expect(await read("ill")).toMatchObject({ kind: "ok" });
    expect(await counted("ill")).toEqual({ count: 3, notModified: 0 });
    for (const wrong of [{ status: 99 }, { status: "500" }, {}, null, { hold: "yes" }]) {
      expect((await mode("ill", wrong)).status, JSON.stringify(wrong)).toBe(400);
    }
    await fetch(`${origin}/reset/ill`, { method: "POST" });
    expect(await counted("ill")).toEqual({ count: 0, notModified: 0 });
    expect(await read("ill")).toMatchObject({ code: "gone" });
  });

  it("holds its answers until it is told to go on", async () => {
    await put("slow", EVENT);
    await mode("slow", { hold: true });
    let answered = false;
    const reading = read("slow").then((found) => {
      answered = true;
      return found;
    });
    while ((await counted("slow")).count === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(answered).toBe(false);
    await mode("slow", { hold: false });
    expect(await reading).toMatchObject({ kind: "ok" });
  });
});
