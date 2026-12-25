import type { AgreementGap } from "./agreement";
import { bookingsPaneHref } from "./panes";
import type { GateReason } from "./types";

/*
 * The way to what an own entry and a calendar wait for (ADR 0110 §17): Optionen's list "Was noch fehlt"
 * (`AcceptGroup`), and in it the card of the contract or of the health question. The list also holds what only visitors
 * wait for, the legal notice first, so its top would leave the named card below a phone's screen.
 */

/** The two cards an own entry and a calendar wait for. */
const CARDS = ["dpa", "health"] as const satisfies readonly GateReason[];
export type MissingCard = (typeof CARDS)[number];

/** The card the words about `gaps` name first. */
export const firstCard = (gaps: readonly AgreementGap[]): MissingCard => (gaps[0] === "health" || gaps[0] === "healthYes" ? "health" : "dpa");

/** The list's title, the target when neither of the two cards is there. */
export const MISSING_TITLE_ID = "bookings-missing";
/** The title of a reason's card. */
export const reasonTitleId = (reason: GateReason) => `${MISSING_TITLE_ID}-${reason}`;

/** The address that leads there from another pane; the list goes to the card once it is drawn and cleans the address. */
export const missingHref = (card: MissingCard) => `${bookingsPaneHref("options")}#fehlt-${card}`;
/** The card such an address asks for; null for any other address. */
export const cardAsked = (hash: string): MissingCard | null => CARDS.find((card) => hash === `#fehlt-${card}`) ?? null;

/** Optionen › Texte: the words on how to pay, which a paid service waits for (ADR 0143). */
export const TEXTS_TITLE_ID = "bookings-texts";
export const PAYMENT_FIELD_ID = "bookings-payment";
const TEXTS_HASH = "#texte";
export const textsHref = () => `${bookingsPaneHref("options")}${TEXTS_HASH}`;
export const textsAsked = (hash: string): boolean => hash === TEXTS_HASH;

/** To the field for those words, with the focus. Answers what took it. */
export function toTexts(): HTMLElement | null {
  document.getElementById(TEXTS_TITLE_ID)?.scrollIntoView({ block: "start" });
  const field = document.getElementById(PAYMENT_FIELD_ID);
  field?.focus({ preventScroll: true });
  return field;
}

/** To the card (once it is done: to the other one), with the focus: the way on from there is by keyboard too. Answers what took it. */
export function toMissing(asked: MissingCard): HTMLElement | null {
  const card = document.getElementById(reasonTitleId(asked)) ?? CARDS.map((reason) => document.getElementById(reasonTitleId(reason))).find((title) => title !== null);
  const title = card ?? document.getElementById(MISSING_TITLE_ID);
  (card?.closest("[data-gate-reason]") ?? title)?.scrollIntoView({ block: "start" });
  title?.focus({ preventScroll: true });
  return title;
}
