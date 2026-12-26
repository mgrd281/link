/**
 * No relay for phishing (ADR 0110 §10): every text a creator wrote that goes into an e-mail to a visitor (a service's
 * title and description, a place's label and public detail, the policy, the payment note, the message with a cancel or
 * a decline, the display name) leaves here as plain text with every address in it replaced by "[Link entfernt]". What
 * was agreed for a paid appointment is the exception: it stays to the letter, but no link (unlinkedWords in
 * features/email/templates/booking-agreement.ts). What a visitor typed goes through here too: their name, and everything in
 * a declaration of withdrawal, whose receipt may go to an address nobody has checked.
 *
 * An address is anything a mail client might turn into a link or a reader might type in: a URL with a scheme
 * (`https://`, `ftp://`, `mailto:`, `javascript:` …), anything starting with `www.`, an e-mail address, and a bare
 * domain (`example.com/path`, `beispiel.de`, punycode `xn--bcher-kva.de`, an internationalised name, a name written with
 * full-width or ideographic dots, `example．com`). A bare domain needs a top-level part of two or more lowercase Latin
 * letters (or `xn--`), so "z. B.", "ca. 30 Min." or "Mo.–Fr." stay. With capital letters, or in a script without Latin
 * ones, "St.Pauli" and a sentence without a space after its full stop look the same: there it is a domain where the ending
 * is a well-known one, for some only before a path. The rule errs towards removing.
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
/** Endings that make a domain in any case ("PAYPAL-HILFE.COM"): much used, and no word a sentence may begin with. */
const ENDING =
  "(?:com|net|org|biz|xyz|dev|gmbh|sparkasse|eu|de|ch|li|lu|nl|pl|cz|sk|hu|dk|se|fi|ee|lv|lt|uk|ro|bg|gr|hr|rs|mk|tr|ru|ua|kz|md|ge|az|cy|mt|ae|qa|kw|jo|lb|iq|ir|eg|dz|tn|ly|pk|bd|lk|cn|hk|tw|jp|kr|sg|vn|ph|nz|mx|br|cl|za|ng|ke|gh|tv|cc|ws|io|ai|gg|fm|nu|pw|tk|ml|ga|cf|gq|рф)";
/** Others that are words or abbreviations too ("Bitte pünktlich.Am Eingang klingeln"): a domain where a path follows. */
const WORD_ENDING =
  "(?:info|app|shop|store|online|site|website|web|page|link|click|live|life|world|email|mail|help|support|center|cloud|digital|media|news|blog|wiki|top|club|vip|team|group|company|services|solutions|finance|money|pay|cash|credit|loan|bank|games|today|jetzt|name|pro|example|at|fr|it|es|pt|be|no|ie|is|si|ba|me|al|am|il|sa|om|bh|ma|in|my|th|id|au|us|ca|ar|co|pe|to|so|sh|im|je|la|st)";
/** An ending without a Latin letter: no space after a full stop is common there, so it counts before a path alone. */
const OTHER_ENDING = "(?:(?!\\p{Script=Latin})\\p{L}){2,24}";
/** What may follow a host: a port, a path, a query or a fragment, up to the next space. */
const TAIL = "(?:[:/?#]\\S*)?";

/** A URL with a scheme, or anything starting with `www.` (any case). */
const SCHEMED = new RegExp(
  [`\\b[a-z][a-z0-9+.-]{1,20}:\\/\\/\\S+`, `\\b(?:mailto|javascript|data|vbscript|file|sms|callto|skype|intent):\\S+`, `\\bwww${DOT}\\S+`].join("|"),
  "giu",
);

/** What a bare domain or an e-mail address begins with: never glued to a word before it. */
const START = "(?<![\\p{L}\\p{N}@])";
const LOCAL = "[\\p{L}\\p{N}._%+-]+@";
/** An e-mail address, or a bare domain with a lowercase top-level part. */
const BARE = new RegExp(`${START}(?:${LOCAL}(?:${LABEL}${DOT})+(?:\\p{L}{2,24}|${TLD})|(?:${LABEL}${DOT})+${TLD})(?![\\p{L}\\p{N}])${TAIL}`, "gu");
/** A bare domain with one of the endings above, in any case. */
const NAMED = new RegExp(`${START}(?:${LABEL}${DOT})+(?:${ENDING}(?![\\p{L}\\p{N}])${TAIL}|(?:${WORD_ENDING}|${OTHER_ENDING})(?![\\p{L}\\p{N}])[/?#]\\S+)`, "giu");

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
  return text.replace(SCHEMED, replace).replace(BARE, replace).replace(NAMED, replace);
}

/** Whether `text` holds anything `stripLinks` would remove. */
export const holdsLink = (text: string): boolean => stripLinks(text, "en") !== text;
