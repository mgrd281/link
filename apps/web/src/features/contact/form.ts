/**
 * The contact form's rules (/kontakt, ADR 0131), shared by the form in the browser and its route, so both refuse the same
 * things. No zod here: the page loads no more than its own few checks.
 */
export const CONTACT_LIMITS = { name: { max: 80 }, email: { max: 254 }, message: { min: 10, max: 4000 } } as const;

export type ContactField = "email" | "message";
export const CONTACT_FIELDS: readonly ContactField[] = ["email", "message"];

export interface ContactInput {
  /** Optional: how to address the answer. */
  name: string;
  email: string;
  message: string;
  /** A field no person sees (`contact-form.tsx`): programs that fill in every field give themselves away with it. */
  more: string;
  locale: "de" | "en" | "ar";
}

/**
 * One address with a dot in its domain, and nothing that could break out of a mail header or show another address than
 * the one the answer goes to (`\p{C}`: control characters, and the invisible ones that turn the reading direction).
 */
const EMAIL = /^[^\s\p{C}@<>"(),:;\\[\]]+@(?:[^\s\p{C}@<>"(),:;\\[\].]+\.)+[^\s\p{C}@<>"(),:;\\[\].]{2,}$/u;

/** The fields to correct, in the form's order (empty: it can be sent). */
export function contactProblems({ email, message }: Pick<ContactInput, "email" | "message">): ContactField[] {
  const address = email.trim();
  const words = message.trim();
  return [
    ...(address.length > CONTACT_LIMITS.email.max || !EMAIL.test(address) ? (["email"] as const) : []),
    ...(words.length < CONTACT_LIMITS.message.min || words.length > CONTACT_LIMITS.message.max ? (["message"] as const) : []),
  ];
}
