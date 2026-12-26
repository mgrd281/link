"use server";

import { EMAIL } from "@/features/bookings/email-rule";
import { bookingsEnabled } from "@/lib/flags";

import { NO_FIELDS, type FieldName, type Fields, type FlowOutcome } from "../outcome";

/**
 * An example flow's step 3 without JavaScript (ADR 0110 §16, plan B4 item 3): the form posts here, nothing is booked,
 * stored or sent, and the answer is the example's last screen ("Beispiel: Es wurde nichts gebucht …"), or the form
 * again with what is missing. With JavaScript the island shows that screen itself and nothing leaves the browser.
 * Bound to the status the last screen shows, the option's minutes and the fields the example asks for.
 */

const value = (form: FormData, name: string): string => {
  const entry = form.get(name);
  return typeof entry === "string" ? entry.slice(0, 400) : "";
};

// A server action is async by contract, even one that reads nothing.
// eslint-disable-next-line @typescript-eslint/require-await
export async function exampleAction(status: string, minutes: number, required: readonly (keyof Fields)[], _previous: FlowOutcome | null, form: FormData): Promise<FlowOutcome | null> {
  if (!bookingsEnabled) return null;
  const fields: Fields = { ...NO_FIELDS, name: value(form, "name"), email: value(form, "email"), phone: value(form, "phone"), address: value(form, "address"), note: value(form, "note") };
  const errors: FieldName[] = [];
  if (fields.name.trim() === "") errors.push("name");
  if (!EMAIL.test(fields.email.trim())) errors.push("email");
  for (const name of required) if (fields[name].trim() === "") errors.push(name);
  if (errors.length > 0) return { kind: "details", fields, key: value(form, "idempotencyKey"), errors, notice: null };
  const start = Date.parse(value(form, "startsAt"));
  if (Number.isNaN(start)) return { kind: "details", fields, key: value(form, "idempotencyKey"), errors: [], notice: "failed" };
  const startsAt = new Date(start).toISOString();
  return {
    kind: "success",
    token: "",
    key: "",
    receipt: "",
    email: fields.email.trim(),
    booking: { reference: "", status: status === "requested" ? "requested" : "confirmed", startsAt, endsAt: new Date(start + minutes * 60_000).toISOString(), expiresAt: null },
    mail: null,
    corrected: false,
    correctError: false,
  };
}
