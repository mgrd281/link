import { isKitEmail } from "@linkyo/blocks/rules";

/**
 * The media kit's enquiry (ADR 0095): a mailto link that opens the brand's own mail program with a
 * subject and a body in the page's language, asking what a creator settles first (brand, campaign,
 * deliverables, usage rights, timing, budget). Linkyo sends and stores nothing.
 */

/** Mail programs and browsers cut long mailto links: past this length the body is left out. */
export const ENQUIRY_MAX = 2000;

/** Percent-encoded, every line break as CRLF (`%0D%0A`), as RFC 6068 asks of a mailto body. */
const enc = (text: string): string => encodeURIComponent(text.replace(/\r\n|\r|\n/g, "\r\n"));

/**
 * `mailto:<email>?subject=…&body=…`, under `ENQUIRY_MAX` characters (the body is dropped when it would not
 * fit). The address is placed as it is, so it must be a well-formed one (`isKitEmail`, the schema's own
 * pattern, which has no "?", "&", "%" or line break to smuggle a header in); null otherwise.
 */
export function enquiryHref({ email, subject, body }: { email: string; subject: string; body: string }): string | null {
  if (!isKitEmail(email)) return null;
  const head = `mailto:${email}?subject=${enc(subject)}`;
  const full = `${head}&body=${enc(body)}`;
  return full.length < ENQUIRY_MAX ? full : head;
}
