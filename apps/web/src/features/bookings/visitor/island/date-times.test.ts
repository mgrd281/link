/**
 * Step 2's form as the server draws it. On the way back to a page a browser ticks a radio button by its place in the list,
 * not by its value; the free times may have changed meanwhile, and since what stands in a field early is handed to React
 * (lib/early-input.ts), a time nobody picked would stand in the bar. So this form asks the browser to put nothing back.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { DateTimes, onDay, type DateTimesProps, type DateTimesWords, type StripDay } from "./date-times";

const plural = { one: "", other: "" };
const words = new Proxy({} as DateTimesWords, { get: (_, key) => (key === "dayOpen" ? plural : String(key)) });
const week: StripDay[] = [
  { day: "2027-01-05", state: "open", times: ["10", "11", "12"].map((hour) => ({ start: `2027-01-05T${hour}:00:00.000Z`, repeated: false })) },
];
const props: DateTimesProps = {
  slotsUrl: "/api/bookings/mila/slots?option=o",
  formAction: "/mila/termin",
  hidden: [],
  dayHref: "/mila/termin?day=",
  monthHref: "/mila/termin?view=month",
  lang: "en",
  zone: "Europe/Berlin",
  remote: false,
  tzVisitor: false,
  myZoneHref: null,
  today: "2027-01-05",
  lastDay: "2027-03-01",
  weekStart: 1,
  week,
  selected: "2027-01-05",
  firstFree: null,
  failed: false,
  monthTable: null,
  month: { month: "2027-01", unavailable: {} },
  monthView: false,
  words,
  glyphs: { previous: null, next: null, check: null, calendar: null, forward: null },
};

it("the times' form lets the browser put no tick back, and none is drawn", () => {
  const html = renderToStaticMarkup(createElement(DateTimes, props));
  const form = /<form[^>]*data-booking-times[^>]*>/.exec(html)?.[0];
  expect(form).toMatch(/ autocomplete="off"/i);
  expect(html.match(/<input[^>]*name="start"[^>]*>/g)).toHaveLength(3);
  expect(html).not.toMatch(/<input[^>]*checked=/);
});

it("writes an address for another day and leaves the rest of the choice as it is", () => {
  expect(onDay("/mila/termin?service=a&place=b&day=2027-01-05&tz=visitor", "2027-01-07")).toBe("/mila/termin?service=a&place=b&day=2027-01-07&tz=visitor");
  expect(onDay("https://linkyo.test/mila/termin?service=a", "2027-01-07")).toBe("https://linkyo.test/mila/termin?service=a&day=2027-01-07");
  expect(onDay("/mila/termin", "2027-01-07")).toBe("/mila/termin?day=2027-01-07");
});
