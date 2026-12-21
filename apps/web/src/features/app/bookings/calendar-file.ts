import type { IcsEvent } from "@/lib/ics";

import type { BookingDetail } from "./types";

type CalendarDetail = Pick<BookingDetail, "id" | "status" | "startsAt" | "endsAt" | "sequence" | "serviceTitle" | "visitorName" | "placeLabel" | "placeDetail" | "visitorAddress" | "reference">;

/**
 * "Zu meinem Kalender" in the booking's detail (ADR 0110 §13): the event the owner's own calendar gets. A request is not
 * an appointment yet: it is written TENTATIVE and its title says "Anfrage" (`requestWord`), so a calendar never shows a
 * request that lapses or is declined as a firm date, and a later read of busy times can tell the two apart.
 */
export function ownerCalendarEvent(detail: CalendarDetail, words: { reference: string; request: string }, stamp: Date): IcsEvent {
  const requested = detail.status === "requested";
  const title = detail.visitorName ? `${detail.serviceTitle} · ${detail.visitorName}` : detail.serviceTitle;
  return {
    uid: detail.id,
    stamp,
    start: new Date(detail.startsAt),
    end: new Date(detail.endsAt),
    sequence: detail.sequence,
    status: requested ? "TENTATIVE" : "CONFIRMED",
    summary: requested ? `${title} (${words.request})` : title,
    location: [detail.placeLabel, detail.placeDetail, detail.visitorAddress].filter(Boolean).join(", ") || undefined,
    description: `${words.reference}: ${detail.reference}`,
  };
}
