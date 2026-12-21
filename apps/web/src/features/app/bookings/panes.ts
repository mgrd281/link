/**
 * Buchungen's addresses (ADR 0110 §14), apart from the dashboard's route table so the place reads them without it:
 * the place itself and its four panes, in order, named so no breadcrumb reads "Buchungen › Buchungen".
 */
export const BOOKINGS_HREF = "/app/bookings";

/** The four panes of Buchungen, in order. Übersicht is the place's own address; Leistungen, Zeiten and Optionen sit under it. */
export const BOOKINGS_PANES = ["overview", "services", "hours", "options"] as const;
export type BookingsPane = (typeof BOOKINGS_PANES)[number];

/** A pane's address: Übersicht is the place itself. */
export const bookingsPaneHref = (pane: BookingsPane): string => (pane === "overview" ? BOOKINGS_HREF : `${BOOKINGS_HREF}/${pane}`);

/** The pane an address shows: one of the four, else none (an address outside Buchungen). */
export function bookingsPaneOf(pathname: string): BookingsPane | null {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return BOOKINGS_PANES.find((pane) => bookingsPaneHref(pane) === path) ?? null;
}
