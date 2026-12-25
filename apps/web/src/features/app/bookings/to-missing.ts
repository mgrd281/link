import type { GateReason } from "./types";
import { bookingsPaneHref } from "./panes";

/*
 * The way to what an own entry and a calendar wait for (ADR 0110 §17): Optionen's list "Was noch fehlt"
 * (`AcceptGroup`), and in it the card of the contract or of the health question. The list also holds what only visitors
 * wait for, the legal notice first, so its top would leave the named card below a phone's screen.
 */

/** The list's title, the target when neither of the two cards is there. */
export const MISSING_TITLE_ID = "bookings-missing";
/** The title of a reason's card. */
export const reasonTitleId = (reason: GateReason) => `${MISSING_TITLE_ID}-${reason}`;

/** The address that leads there from another pane; the list goes to the card once it is drawn and cleans the address. */
export const MISSING_ANCHOR = "fehlt";
export const missingHref = `${bookingsPaneHref("options")}#${MISSING_ANCHOR}`;

/** To the first of the two cards, with the focus: the way on from there is by keyboard too. */
export function toMissing() {
  const card = document.getElementById(reasonTitleId("dpa")) ?? document.getElementById(reasonTitleId("health"));
  const title = card ?? document.getElementById(MISSING_TITLE_ID);
  (card?.closest("[data-gate-reason]") ?? title)?.scrollIntoView({ block: "start" });
  title?.focus({ preventScroll: true });
}
