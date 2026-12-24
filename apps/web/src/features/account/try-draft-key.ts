/** Where the page from the homepage's playground waits in this tab (`./try-draft.ts` reads and writes it). */
export const TRY_DRAFT_KEY = "linkyo.try";

/** Whether one waits, without the code that reads it: sign-up shows it, and most visitors bring none. */
export function hasTryDraft(): boolean {
  try {
    return sessionStorage.getItem(TRY_DRAFT_KEY) !== null;
  } catch {
    // Storage can be off (private mode): nothing waits there either.
    return false;
  }
}
