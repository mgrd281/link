/**
 * No relay for phishing (ADR 0110 §10): every text a creator wrote that goes into an e-mail to a visitor (a service's
 * title and description, a place's label and public detail, the policy, the payment note, the message with a cancel or
 * a decline, the display name) leaves here as plain text with every address in it replaced by "[Link entfernt]". What
 * was agreed for a paid appointment is the exception: it stays to the letter, but no link (unlinkedWords in
 * features/email/templates/booking-agreement.ts). What a visitor typed goes through here too: their name, and everything in
 * a declaration of withdrawal, whose receipt may go to an address nobody has checked.
 *
 * An address is anything a mail client might turn into a link or a reader might type in: a URL with a scheme
 * (`https://`, `ftp://`, `mailto:`, `javascript:` …), anything starting with `www.`, an e-mail address, a server's number
 * with a port or a path, and a bare domain (`example.com/path`, `beispiel.de`, punycode `xn--bcher-kva.de`, an
 * internationalised name, a name written with full-width or ideographic dots, `example．com`). In small Latin letters any
 * ending of two or more makes a bare domain, so "z. B.", "ca. 30 Min." or "Mo.–Fr." stay. With capital letters, or in
 * another script, "Dr.Li" and a sentence without a space after its full stop look the same as a domain: there the ending
 * has to be a known one, and the whole has to look like an address (its capitals, a hyphen, a path). The rule errs towards
 * removing, but never takes a booking number: the receipt of a withdrawal repeats what names the contract.
 */

/** The words that stand in for a removed address, in the e-mail's language. */
export const LINK_REMOVED = { de: "[Link entfernt]", en: "[link removed]", ar: "[تمت إزالة الرابط]" } as const;
export type StripLanguage = keyof typeof LINK_REMOVED;

/** Dots a domain may be written with: the full stop, the full-width one, the ideographic ones. */
const DOT = "[.\\uFF0E\\u3002\\uFF61]";
/** One label of a host name: letters or digits of any script, hyphens inside. */
const LABEL = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]{0,61}[\\p{L}\\p{N}])?";
/** The same in capitals. */
const CAPITALS = "[\\p{Lu}\\p{N}](?:[\\p{Lu}\\p{N}-]{0,61}[\\p{Lu}\\p{N}])?";
/** Where a word, and so an ending, is over. */
const END = "(?![\\p{L}\\p{N}])";
/** A booking number as people write it (reference.ts), its dash or a digit telling it from the ending ".ly" before a word. */
const NUMBER = `[Ll][Yy](?:[-–—]\\s?[0-9A-Za-z]{6}|\\s?(?=[A-Za-z]{0,5}[0-9])[0-9A-Za-z]{6})${END}`;
/** The top-level part of a bare domain: lowercase Latin letters but for a degree ("Dr.med.Huber"), or punycode. */
const TLD = `(?!${NUMBER})(?!(?:med|dent|vet|jur|phil|rer|nat|univ|habil|pharm)${END})(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})`;
/** Endings that make a domain in any case ("Paypal-Hilfe.Com"): much used, and no name, word or abbreviation. */
const CLEAR = "com|net|org|biz|xyz|рф";
/** Countries' endings that begin no sentence; some are names and abbreviations ("Dr.De Vries", "2.EG"). */
const COUNTRY =
  "eu|de|ch|at|li|lu|nl|pl|cz|sk|hu|dk|se|fi|ee|lv|lt|uk|ro|bg|gr|hr|rs|mk|tr|ru|ua|kz|md|ge|az|cy|mt|ae|qa|kw|jo|lb|iq|ir|eg|dz|tn|ly|pk|bd|lk|cn|hk|tw|jp|kr|sg|vn|ph|nz|mx|br|cl|za|ng|ke|gh|tv|cc|ws|io|ai|gg|fm|nu|pw|tk|ml|ga|cf|gq|fr|pt|ie|si|ba|me|al|il|sa|om|bh|th|au|ca|ar|co|pe|sh|je|st|ec|bz";
/** Words that are endings too. */
const WORD =
  "gmbh|sparkasse|dev|info|app|shop|store|online|site|website|web|page|link|click|live|life|world|email|mail|help|support|security|center|cloud|digital|social|media|news|blog|wiki|top|club|vip|team|group|company|services|solutions|direct|finance|money|pay|cash|credit|loan|bank|games|today|jetzt|name|pro|example|care|rest|win|cam|uno|lol|zip|icu|cyou|sbs|cfd|buzz|asia|mobi";
/** Endings that sentences begin with ("Bitte pünktlich.Am Eingang klingeln"): a domain before a path alone. */
const STARTER = "am|im|in|is|it|no|so|to|be|la|es|us|my|id|ma";
/** Endings in other scripts: no space after a full stop is common there, so they count before a path alone. */
const OTHER_SCRIPT =
  "شبكة|موقع|كوم|عرب|بازار|السعودية|امارات|مصر|الاردن|المغرب|الجزائر|تونس|عمان|قطر|فلسطين|سورية|عراق|ایران|پاکستان|рус|бел|бг|мкд|мон|срб|укр|қаз|ею|онлайн|сайт|орг|ком|ελ|ευ|ישראל|קום|中国|中國|公司|网络|網絡|在线|网址|商城|商店|香港|台湾|台灣|한국|닷컴|みんな|コム";
/** One of `endings`, never the beginning of a booking number. */
const ending = (endings: string) => `(?!${NUMBER})(?:${endings})${END}`;
/** What may follow a host: a port, a path, a query or a fragment, up to the next space. */
const TAIL = "(?:[:/?#]\\S*)?";
/** A path, a query or a fragment that is there. */
const PATH = "[/?#]\\S+";

/** A URL with a scheme, or anything starting with `www.` (any case). */
const SCHEMED = new RegExp(
  [`\\b[a-z][a-z0-9+.-]{1,20}:\\/\\/\\S+`, `\\b(?:mailto|javascript|data|vbscript|file|sms|callto|skype|intent):\\S+`, `\\bwww${DOT}\\S+`].join("|"),
  "giu",
);

/** What a bare domain or an e-mail address begins with: never glued to a word before it. */
const START = "(?<![\\p{L}\\p{N}@])";
const LOCAL = "[\\p{L}\\p{N}._%+-]+@";
/** An e-mail address, or a bare domain with a lowercase top-level part. */
const BARE = new RegExp(`${START}(?:${LOCAL}(?:${LABEL}${DOT})+(?:\\p{L}{2,24}|${TLD})|(?:${LABEL}${DOT})+${TLD})${END}${TAIL}`, "gu");
/** A bare domain all in capitals: at least five characters or a hyphen before a known ending ("DR.DE VRIES" is none). */
const SHOUTED = new RegExp(`${START}(?:${CAPITALS}${DOT})*(?=[\\p{Lu}\\p{N}-]{5}|[\\p{Lu}\\p{N}]+-)${CAPITALS}${DOT}${ending(`${COUNTRY}|${WORD}`.toUpperCase())}${TAIL}`, "gu");
/** A bare domain in any case: a clear ending, a country's after a hyphen, or a known one before a path. */
const NAMED = new RegExp(
  `${START}(?:${LABEL}${DOT})*?(?:${[
    `${LABEL}${DOT}${ending(CLEAR)}${TAIL}`,
    `(?=[\\p{L}\\p{N}]+-)${LABEL}${DOT}${ending(COUNTRY)}${TAIL}`,
    `(?=[\\p{L}\\p{N}-]{3})${LABEL}${DOT}(?!li${END})${ending(`${COUNTRY}|${WORD}|${STARTER}`)}${PATH}`,
    `${LABEL}${DOT}${ending(`me|co|${OTHER_SCRIPT}`)}${PATH}`,
  ].join("|")})`,
  "giu",
);
/** A server's number, where something of it is to be opened. */
const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const SERVER = new RegExp(`(?<![\\p{L}\\p{N}.])(?:${OCTET}\\.){3}${OCTET}(?::\\d{2,5}(?:${PATH})?|${PATH})`, "gu");
/** A booking number that an address was read out of ("LY-7K2M9Q.am 10. März"). */
const NUMBERED = new RegExp(`^(?:${LABEL}${DOT})*?(${NUMBER})(?=${DOT})`, "u");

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
  const replace = (match: string): string => {
    const number = NUMBERED.exec(match)?.[1];
    return `${number === undefined ? "" : `${number} `}${removed}${trailingOf(match)}`;
  };
  return [SCHEMED, BARE, SHOUTED, NAMED, SERVER].reduce((words, address) => words.replace(address, replace), text);
}

/** Whether `text` holds anything `stripLinks` would remove. */
export const holdsLink = (text: string): boolean => stripLinks(text, "en") !== text;
