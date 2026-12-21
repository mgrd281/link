import { describe, expect, it } from "vitest";

import { buildCalendar, parseCalendar, unescapeText } from "@/lib/ics";

import { ownerCalendarEvent } from "./calendar-file";

const detail = {
  id: "7d0f5c0e-8a52-4f53-9d8e-5d6f0a1b2c3d",
  status: "confirmed" as const,
  startsAt: "2027-05-10T08:00:00Z",
  endsAt: "2027-05-10T08:30:00Z",
  sequence: 0,
  serviceTitle: "Beratung",
  visitorName: "Mia Schulz",
  placeLabel: "Video",
  placeDetail: null,
  visitorAddress: null,
  reference: "LY-4K7Q",
};
const words = { reference: "Buchungsnummer", request: "Anfrage" };

describe("Zu meinem Kalender (review of B6): a request is never a firm date in the owner's calendar", () => {
  it("writes a confirmed booking CONFIRMED under its plain title", () => {
    const event = ownerCalendarEvent(detail, words, new Date("2027-05-01T00:00:00Z"));
    expect(event.status).toBe("CONFIRMED");
    expect(event.summary).toBe("Beratung · Mia Schulz");
  });

  it("writes a request TENTATIVE and says so in its title", () => {
    const event = ownerCalendarEvent({ ...detail, status: "requested" }, words, new Date("2027-05-01T00:00:00Z"));
    expect(event.status).toBe("TENTATIVE");
    expect(event.summary).toBe("Beratung · Mia Schulz (Anfrage)");
    const file = buildCalendar({ prodId: "-//Linkyo//Bookings//EN", events: [event] });
    expect(file).toContain("STATUS:TENTATIVE\r\n");
    expect(file).not.toContain("STATUS:CONFIRMED");
    const vevent = parseCalendar(file).components.find((component) => component.name === "VEVENT");
    expect(unescapeText(vevent?.properties.find((property) => property.name === "SUMMARY")?.value ?? "")).toBe("Beratung · Mia Schulz (Anfrage)");
  });
});
