/**
 * The e-mail key's normal form (ADR 0110 §10): what makes two spellings of one mailbox count as one address in the
 * booking limits and the link resend. Lower case and trimmed; a `+tag` after the local part removed; for gmail.com and
 * googlemail.com the dots of the local part removed and the domain unified to gmail.com. Only the key is normalised:
 * the booking keeps the address as the visitor typed it (lower-cased by booking_create), and mail goes there.
 */

const GMAIL = new Set(["gmail.com", "googlemail.com"]);

/** The address's key form, or null when it is no address (one @, something on either side, no spaces). */
export function normaliseEmail(address: string): string | null {
  const trimmed = address.trim().toLowerCase();
  if (trimmed.length > 254 || /\s/.test(trimmed)) return null;
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at !== trimmed.indexOf("@") || at === trimmed.length - 1) return null;
  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus > 0) local = local.slice(0, plus);
  if (GMAIL.has(domain)) {
    local = local.replaceAll(".", "");
    domain = "gmail.com";
  }
  return local === "" ? null : `${local}@${domain}`;
}
