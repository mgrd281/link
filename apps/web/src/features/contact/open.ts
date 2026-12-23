import "server-only";

import { readEmailTransport } from "@/features/email/send";
import { COMPANY } from "@/features/legal/company";
import { datenschutz, type LegalDoc } from "@/features/legal/texts";

/** Whether the privacy policy has a section on messages people send us (its heading names it: "Kontakt…"). */
export const policyCoversContact = (policy: LegalDoc = datenschutz()): boolean => policy.some((block) => block.kind === "h2" && block.text.startsWith("Kontakt"));

/**
 * Whether /kontakt offers the form (D3.9): only while an e-mail really goes out (a form that sends nothing would be a
 * dummy), to a real address, and once the privacy policy says what happens with a message (Art. 13 GDPR). Until then the
 * page shows the address, as before. The tests' mailbox ("capture") needs no policy: it never leaves the machine.
 * Both facts are fixed when the site is built, so the page stays static; the route asks again.
 */
export function contactFormOpen({ transport = process.env.EMAIL_TRANSPORT, email = COMPANY.email, policy }: { transport?: string | undefined; email?: string; policy?: LegalDoc } = {}): boolean {
  if (email.includes("[")) return false;
  const by = readEmailTransport(transport);
  return by === "capture" || (by === "tem" && policyCoversContact(policy));
}
