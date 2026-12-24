import { isValidElement } from "react";

/**
 * Linkyo's message formatter for the browser (ADR 0137). next.config.ts puts it in the place of next-intl's
 * (`use-intl/format-message`) in browser code only: that one brings a whole parser and formatter for ICU messages,
 * 10 KB gzip on every page with words in the browser. The server, the e-mails and the tests keep the original.
 *
 * It reads what Linkyo's catalogue uses, nested as deep as you like:
 * - text and `{name}`;
 * - `<tag>…</tag>` (t.rich, t.markup);
 * - `{n, plural, =0 {…} one {…} other {# …}}`;
 * - `{x, select, one {…} other {…}}`.
 *
 * It refuses the rest with an error: quoted signs (`'{'`, `''`), `{n, number}`, dates and times inside a message,
 * `selectordinal`, `offset`, `<br/>`, a choice without `other`. An error behaves as with next-intl: it is reported, and
 * the key stands in the text's place. So a message like that never gets as far as a page: format-message-browser.test.ts
 * reads the whole catalogue through both formatters and names the key that differs. Write the message another way
 * (format the number or date first and hand it over as text) or teach this file the form.
 */

type Values = Record<string, unknown>;
/** Text, `#` (0), `{name}`, `<name>…</name>`, or a choice `{name, plural|select, …}`. */
type Node = string | 0 | { name: string; children?: Node[]; plural?: boolean; options?: Record<string, Node[]> };
interface Options {
  locale: string;
  formatters: {
    getNumberFormat: (locale: string) => Intl.NumberFormat;
    getPluralRules: (locale: string, options: Intl.PluralRulesOptions) => Intl.PluralRules;
  };
}

const NAME = /\s*([\w-]+)\s*/y;
const KEY = /\s*(=?[\w-]+)\s*/y;
const SPACE = /(\s*)/y;

function parse(text: string): Node[] {
  let at = 0;
  const fail = (): never => {
    throw new Error(`Unsupported message at ${String(at)}: ${text}`);
  };
  /** Reads what the pattern finds right here. */
  const word = (pattern: RegExp): string => {
    pattern.lastIndex = at;
    const found = pattern.exec(text) ?? fail();
    at = pattern.lastIndex;
    return found[1] ?? "";
  };
  const expect = (sign: string) => {
    if (!text.startsWith(sign, at)) fail();
    at += sign.length;
  };
  /** Until the closing brace, the closing tag or the end; `counted` inside a plural, where `#` is the number. */
  const nodes = (counted: boolean): Node[] => {
    const list: Node[] = [];
    let literal = "";
    const push = (node?: Node) => {
      if (literal) list.push(literal);
      literal = "";
      if (node !== undefined) list.push(node);
    };
    while (at < text.length && text[at] !== "}") {
      const char = text[at] ?? "";
      const next = text[at + 1] ?? "";
      if (char === "'" && /['{}<>#]/.test(next)) fail();
      if (char === "<" && next === "/") break;
      at += 1;
      if (char === "#" && counted) push(0);
      else if (char === "{") push(argument());
      else if (char === "<" && /[a-z]/i.test(next)) {
        const name = word(NAME);
        expect(">");
        const children = nodes(counted);
        expect("</");
        if (word(NAME) !== name) fail();
        expect(">");
        push({ name, children });
      } else literal += char;
    }
    push();
    return list;
  };
  /** What follows an opening brace, its closing one included. */
  const argument = (): Node => {
    const name = word(NAME);
    if (text[at] === "}") {
      at += 1;
      return { name };
    }
    expect(",");
    const kind = word(NAME);
    if (kind !== "plural" && kind !== "select") fail();
    expect(",");
    const plural = kind === "plural";
    const options: Record<string, Node[]> = {};
    while (text[at] !== "}") {
      const key = word(KEY);
      expect("{");
      options[key] = nodes(plural);
      expect("}");
      word(SPACE);
    }
    at += 1;
    if (!options.other) fail();
    return { name, plural, options };
  };
  const all = nodes(false);
  if (at < text.length) fail();
  return all;
}

const parsed = new Map<string, Node[]>();

/** The message's parts in order: neighbouring texts joined, elements as they come. `count` is what `#` stands for. */
function render(list: Node[], values: Values, options: Options, count: number): unknown[] {
  const out: unknown[] = [];
  const add = (part: unknown) => {
    const last = out.length - 1;
    if (typeof part === "string" && typeof out[last] === "string") out[last] += part;
    else out.push(part);
  };
  const { locale, formatters } = options;
  for (const node of list) {
    if (typeof node === "string") add(node);
    else if (node === 0) add(formatters.getNumberFormat(locale).format(count));
    else {
      const { name, children, plural, options: choices } = node;
      if (!(name in values)) throw new Error(`The value "${name}" is missing.`);
      const value = values[name];
      if (children) {
        const made = (value as (chunks: unknown[]) => unknown)(render(children, values, options, count));
        for (const part of Array.isArray(made) ? (made as unknown[]) : [made]) add(part);
      } else if (choices) {
        const pick = (key: string) => (Object.hasOwn(choices, key) ? choices[key] : undefined);
        const number = Number(value);
        const chosen = plural ? (pick(`=${String(value)}`) ?? pick(formatters.getPluralRules(locale, { type: "cardinal" }).select(number))) : pick(String(value));
        for (const part of render(chosen ?? pick("other") ?? [], values, options, number)) add(part);
      }
      // A number is written as it is (a page formats it first where it matters); null, undefined and false are nothing.
      else add(/^(?:string|number|bigint)$/.test(typeof value) ? String(value) : value === false ? "" : (value ?? ""));
    }
  }
  return out;
}

export default function formatMessage(_path: string, message: unknown, values: Values | undefined, options: Options): unknown {
  if (typeof message !== "string") throw new Error("Not a message.");
  // Without values a message is its own text, as with next-intl; in development a forgotten value is said (it says it there too).
  if (!values && !/'[{}<#|']/.test(message) && !(process.env.NODE_ENV === "development" && /<|{/.test(message))) return message;
  let list = parsed.get(message);
  if (!list) parsed.set(message, (list = parse(message)));
  const out = render(list, values ?? {}, options, 0);
  if (out.length !== 1) return out.length > 1 ? out : "";
  const [only] = out;
  return typeof only === "string" || Array.isArray(only) || isValidElement(only) ? only : String(only);
}
/** `t.raw` works: the messages reach the browser as they are written. */
formatMessage.raw = true;
