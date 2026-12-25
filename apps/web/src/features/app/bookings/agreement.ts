import type { BookingsState } from "./types";

/*
 * What stands before other people's details may be entered here (ADR 0110 §17): the contract for data processing and
 * the health question answered "no". An own entry and a calendar wait for both; everything that is there already is
 * read, moved, cancelled and deleted as ever. The database refuses the two as well (`linkyo:agreement`), the contract
 * first; the screens say it before anything can fail, from the state they have anyway.
 */

/** `healthYes`: the question is answered, so nobody is asked to answer it again; bookings are not there for it yet. */
export type AgreementGap = "dpa" | "health" | "healthYes";

/** What is missing, in the order it is asked for; nothing while the state is not read yet (the database decides then). */
export function agreementGaps(state: Pick<BookingsState, "dpa" | "settings"> | null): readonly AgreementGap[] {
  if (state === null) return [];
  if (state.settings.healthAnswer === "yes") return ["healthYes"];
  const gaps: AgreementGap[] = [];
  if (!state.dpa.ok) gaps.push("dpa");
  if (state.settings.healthAnswer !== "no") gaps.push("health");
  return gaps;
}
