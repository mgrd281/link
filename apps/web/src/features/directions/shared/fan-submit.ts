/**
 * A real sign-up form's way with JavaScript (ADR 0122): the same fields as the plain form, as JSON, to our own route,
 * without cookies. Not part of a creator page's code (ADR 0008): the form's island (`NewsletterFormIsland` in
 * `./players.tsx`) imports this when the field is first focused, or at the latest on submit.
 */

/** What the island can show: the e-mail is on its way, or a problem it has words for. */
const ANSWERS: readonly string[] = ["sent", "invalid", "full", "busy", "limited", "unavailable", "failed"];

/** Posts the form and answers the state the route gave ("failed" for anything else). Rejects when the network does. */
export async function sendSignUp(form: HTMLFormElement): Promise<string> {
  const response = await fetch("/api/fans/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.fromEntries(new FormData(form))),
    credentials: "omit",
  });
  const { state } = (await response.json()) as { state?: unknown };
  return typeof state === "string" && ANSWERS.includes(state) ? state : "failed";
}
