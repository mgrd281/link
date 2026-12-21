/**
 * No relay for phishing (ADR 0110 §10): every text a creator wrote that goes into an e-mail to a visitor (a service's
 * title and description, a place's label and public detail, the policy, the payment note, the message with a cancel or
 * a decline, the display name) leaves here as plain text with every address in it replaced by "[Link entfernt]".
 * A visitor's own name goes through here too; nothing else a visitor typed reaches a visitor's e-mail.
 *
 * An address is anything a mail client might turn into a link or a reader might type in: a URL with a scheme
 * (`https://`, `ftp://`, `mailto:`, `javascript:` …), anything starting with `www.`, an e-mail address, and a bare
 * domain (`example.com/path`, `beispiel.de`, punycode `xn--bcher-kva.de`, an internationalised name, a name written with
 * full-width or ideographic dots, `example．com`). A bare domain needs a top-level part of two or more lowercase Latin
 * letters (or `xn--`), so "z. B.", "ca. 30 Min." or "Mo.–Fr." stay; the rule errs towards removing.
 */

/** The words that stand in for a removed address, in the e-mail's language. */
export const LINK_REMOVED = { de: "[Link entfernt]", en: "[link removed]", ar: "[تمت إزالة الرابط]" } as const;
export type StripLanguage = keyof typeof LINK_REMOVED;

/** Dots a domain may be written with: the full stop, the full-width one, the ideographic ones. */
const DOT = "[.\\uFF0E\\u3002\\uFF61]";
/** One label of a host name: letters or digits of any script, hyphens inside. */
const LABEL = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]{0,61}[\\p{L}\\p{N}])?";
/** The top-level part of a bare domain: lowercase Latin letters, or punycode. */
const TLD = "(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})";
/** What may follow a host: a port, a path, a query or a fragment, up to the next space. */
const TAIL = "(?:[:/?#]\\S*)?";

/** A URL with a scheme, or anything starting with `www.` (any case). */
const SCHEMED = new RegExp(
  [`\\b[a-z][a-z0-9+.-]{1,20}:\\/\\/\\S+`, `\\b(?:mailto|javascript|data|vbscript|file|sms|callto|skype|intent):\\S+`, `\\bwww${DOT}\\S+`].join("|"),
  "giu",
);

/** An e-mail address or a bare domain, not glued to a word before it (case-sensitive: the top-level part is lowercase). */
const BARE = new RegExp(`(?<![\\p{L}\\p{N}@])(?:[\\p{L}\\p{N}._%+-]+@)?(?:${LABEL}${DOT})+${TLD}(?![\\p{L}\\p{N}])${TAIL}`, "gu");

/** Punctuation that closes a sentence, not an address: left after the replacement. */
const TRAILING = /[.,;:!?)\]}"'»“”’\u3002\uFF0E\uFF61]$/u;

const count = (text: string, char: string): number => text.split(char).length - 1;

/** The punctuation at the end of a match that belongs to the sentence: a closing bracket only when it opens nowhere inside. */
function trailingOf(match: string): string {
  let end = match.length;
  while (end > 0) {
    const char = match.charAt(end - 1);
    if (!TRAILING.test(char)) break;
    const pair = char === ")" ? "(" : char === "]" ? "[" : char === "}" ? "{" : null;
    if (pair !== null && count(match.slice(0, end), pair) >= count(match.slice(0, end), char)) break;
    end -= 1;
  }
  return match.slice(end);
}

/** `text` with every address in it replaced by `LINK_REMOVED[language]`; everything else as it was. */
export function stripLinks(text: string, language: StripLanguage = "de"): string {
  const removed = LINK_REMOVED[language];
  const replace = (match: string): string => `${removed}${trailingOf(match)}`;
  return text.replace(SCHEMED, replace).replace(BARE, replace);
}

/** Whether `text` holds anything `stripLinks` would remove. */
export const holdsLink = (text: string): boolean => stripLinks(text, "en") !== text;
