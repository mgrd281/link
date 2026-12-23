/** What a report's text may hold: at most this much is read, and at most this much is kept. */
const READ = 500;
const KEEP = 200;
const STACK_READ = 8_000;
const FRAMES = 5;

/** JavaScript's own names: the only quoted words a message keeps ("reading 'map'"); every other quote is content. */
const OWN_NAMES = new Set(
  "length map filter find findIndex forEach some every slice splice includes indexOf join split replace trim match test push pop shift sort concat flat keys values entries get set has add delete then catch call apply bind current toString toFixed toLowerCase toUpperCase startsWith endsWith charAt at reduce".split(" "),
);

/** Endings of the addresses people type most. A dotted name that ends otherwise ("Intl.ListFormat") is code. */
const HOST =
  /\bwww\.\S+|\b(?:[a-z0-9-]+\.)+(?:de|com|net|org|eu|io|app|at|ch|li|lu|fr|it|es|nl|be|pl|cz|dk|se|tr|gr|uk|us|ae|sa|eg|ma|me|co|tv|fm|cc|to|info|biz|shop|store|studio|art|music|photo|photography|gallery|design|agency|media|club|live|events|link|page|site|online|blog|website|dev|xyz|berlin|hamburg|koeln|bayern|wien|swiss)\b(?! is not (?:a function|a constructor|iterable|defined)\b)(?::\d+\b)?/gi;

/** A text without anything we can tell is a person's: safe to send, to store and to show to the team. Idempotent. */
export function scrubText(raw: string): string {
  // Cut at a space, so the end never holds half an address that the rules below would not know.
  return (raw.length > READ ? raw.slice(0, READ).replace(/\S+$/, "") : raw)
    .replace(/[\s\p{Cc}]+/gu, " ")
    // Postgres' DETAIL repeats a row's values without quotes: nothing after its first words stays.
    .replace(/(?:Failing row contains|Key) \(.*$/i, "<text>")
    // What a browser repeats without quotes: the address, the pattern or the number a person typed.
    .replace(/\S.* is not a valid (\w+)/, "<text> is not a valid $1")
    .replace(/Invalid regular expression: .*$/, "Invalid regular expression: <text>")
    .replace(/Cannot convert .* to a BigInt/, "Cannot convert <text> to a BigInt")
    .replace(/Failed to parse URL from .*$/, "Failed to parse URL from <text>")
    .replace(/Unexpected (\w+) .* is not valid JSON/, "Unexpected $1 <text> is not valid JSON")
    .replace(
      /(operator to search for|Iterator value|Invalid (?:time zone specified|currency code) ?:|[Cc]an(?:not|'t) (?:create|add|define|redefine) property|Object or null:|Class extends value|Promise resolver) .*$/,
      "$1 <text>",
    )
    // To the last quote: a value may hold an apostrophe itself.
    .replace(/\((reading|setting) '(.*)'\)/, (_whole: string, verb: string, key: string) => `(${verb} ${OWN_NAMES.has(key) ? key : "<text>"})`)
    .replace(/"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»|`[^`]*`|'[^']*'/g, "<text>")
    // A letter right after a quoted text: the value held a quote or an apostrophe of its own, so its end is unknown.
    .replace(/<text>[\p{L}\p{N}].*$/u, "<text>")
    .replace(/["“„«`].*$/, "<text>")
    .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/\S*|\b(?:data|blob|mailto|tel|javascript):\S+/gi, "<url>")
    .replace(/\S*%[0-9a-f]{2}\S*/gi, "<text>")
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu, "<email>")
    .replace(/\S*@\S*/g, "<name>")
    .replace(/\b[\w-]+(?:\.[\w-]+)+\/\S*/g, "<url>")
    .replace(HOST, "<url>")
    .replace(/\d{1,3}(?:\.\d{1,3}){3}[\w.:]*/g, "<ip>")
    .replace(/(^|[^\w.:>])(?:[0-9a-f]{0,4}:){2,}[\w.:]*/gi, "$1<ip>")
    .replace(/(^|[\s(:,])\.{0,2}\/[^\s)]+/g, "$1<path>")
    .replace(/\?\S+|[\w.[\]-]+=\S*/g, "<query>")
    .replace(/\beyJ[\w-]{5,}(?:\.[\w-]+)*|[\w+/=-]{24,}/g, "<token>")
    .replace(/\b(?=[A-Za-z_-]*\d)(?=[\d_-]*[A-Za-z])[\w-]{10,}\b/g, "<id>")
    .replace(/(?:\+|\b00)?\(?\p{Nd}(?:[ ./()\-\u2010-\u2015]{0,3}\p{Nd}){6,}|\p{Nd}{5,}/gu, "<number>")
    .replace(/\S*[^\p{ASCII}]\S*/gu, "<text>")
    .replace(/[?@]/g, "")
    .replace(/ {2,}/g, " ")
    .replace(/<text>(?: <text>)+/g, "<text>")
    .slice(0, KEEP)
    .trim();
}

/** Our own files in a stack, as `file.js:line:column`, at most five, one per line. Nothing else of a stack is read. */
export function framesOf(stack: string): string {
  return [...stack.slice(0, STACK_READ).matchAll(/\/_next\/static\/chunks\/([\w.~-]{1,80}\.js)(?:\?[^\s:)]{0,200})?:(\d{1,6}):(\d{1,7})/g)]
    .slice(0, FRAMES)
    .map(([, file, line, column]) => `${file}:${line}:${column}`)
    .join("\n");
}
