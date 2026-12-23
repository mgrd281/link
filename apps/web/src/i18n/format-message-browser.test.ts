import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import formatInBrowser from "./format-message-browser";

/**
 * The browser formats the messages with Linkyo's own small formatter, the server with next-intl's (next.config.ts,
 * ADR 0137). Both must say the same, or a page changes its words the moment its scripts run. So this reads the whole
 * catalogue, every string in de, en and ar, through both, with every value a page really hands over and with the ones
 * it should not. A message one of the two cannot read fails here by its key.
 */

type Values = Record<string, unknown>;
type Format = (path: string, message: unknown, values: Values | undefined, options: ReturnType<typeof optionsFor>) => unknown;

/** What the formatter's parser (FormatJS) makes of a message: only the parts read here. */
interface Part {
  type: number;
  value: string;
  options?: Record<string, { value: Part[] }>;
  children?: Part[];
}

// next-intl brings `use-intl` and that one the parser; neither stands in apps/web/node_modules, so they are looked up from there.
const from = (file: string) => createRequire(file);
const useIntl = from(from(import.meta.url).resolve("next-intl")).resolve("use-intl/format-message");
const load = (file: string) => import(/* @vite-ignore */ pathToFileURL(file).href) as Promise<Record<string, unknown>>;
/** The package has a file for production (what is live) and one for `next dev`; which of them it gives a test is no matter of ours. */
const fileFor = (mode: "production" | "development") => useIntl.replace(/([\\/]esm[\\/])\w+/, `$1${mode}`);
const formatOnServer = (await load(fileFor("production"))).default as Format & { raw: boolean };
const { IntlMessageFormat } = (await load(from(useIntl).resolve("intl-messageformat"))) as {
  IntlMessageFormat: new (message: string, locale: string) => { getAst: () => Part[] };
};

const CATALOGUE = { de, en, ar } as Record<string, unknown>;
const LOCALES = ["de", "en", "ar"] as const;

/** Every string of a message file by its dotted key, the strings inside lists too. */
function* strings(node: unknown, path = ""): Generator<[string, string]> {
  if (typeof node === "string") yield [path, node];
  else if (typeof node === "object" && node !== null) for (const [key, value] of Object.entries(node)) yield* strings(value, path ? `${path}.${key}` : key);
}

/** The formatters next-intl hands over, made once per locale like its own cache. */
function optionsFor(locale: string) {
  const once = <T,>(make: (options?: object) => T) => {
    const made = new Map<string, T>();
    return (_locale: string, options?: object) => {
      const key = JSON.stringify(options ?? {});
      const known = made.get(key) ?? make(options);
      made.set(key, known);
      return known;
    };
  };
  const formatters = {
    getNumberFormat: once((options) => new Intl.NumberFormat(locale, options)),
    getPluralRules: once((options) => new Intl.PluralRules(locale, options)),
    getDateTimeFormat: once((options) => new Intl.DateTimeFormat(locale, options)),
  };
  const cache = { dateTime: {}, number: {}, message: {}, relativeTime: {}, pluralRules: {}, list: {}, displayNames: {} };
  return { locale, timeZone: "Europe/Berlin", formatters, cache };
}

/** An error reads the same to the visitor whoever throws it: next-intl reports it and shows the key. */
const FAILED = Symbol("next-intl shows the key");
const outcome = (format: Format, path: string, message: string, values: Values | undefined, options: ReturnType<typeof optionsFor>): unknown => {
  try {
    return format(path, message, values, options);
  } catch {
    return FAILED;
  }
};
const same = (one: unknown, two: unknown): boolean => one === two || (typeof one === "object" && isDeepStrictEqual(one, two));

const NUMBERS = [0, 1, 2, 3, 5, 11, 100, 1.5, 1234, 1_000_000];
const DAY = new Date("2026-12-23T16:10:00Z");
/** What stands where a message names a value: names and texts, numbers, dates, elements, and what a page might leave out. */
const TEXTS: unknown[] = [
  "Mara Lindqvist",
  "<b>Kim & Söhne</b> {name} #1 'x' </b>",
  "سارة العبدالله",
  "",
  0,
  1,
  1.5,
  1_000_000,
  "23. Dezember 2026, 17:10",
  DAY,
  createElement("time", { dateTime: "2026-12-23" }, "heute"),
  ["zwei", " ", "Teile"],
  Number.NaN,
  12n,
  true,
  false,
  null,
  undefined,
];
/** Plurals get their numbers, and once each what is no number. */
const COUNTS: unknown[] = [...NUMBERS, -1, -0, "3", 7n, null, undefined, Number.NaN, "viele"];
/** What a tag is given: an element around its words, plain text around them, only them, nothing, and no function at all. */
const TAGS: unknown[] = [
  (chunks: ReactNode) => createElement("strong", { key: "t0" }, chunks),
  (chunks: string[]) => `<b>${String(chunks)}</b>`,
  (chunks: ReactNode) => chunks,
  () => null,
  "no function",
];

interface Needs {
  texts: Set<string>;
  counts: Set<string>;
  tags: Set<string>;
  selects: Map<string, string[]>;
}

function needsOf(parts: Part[], needs: Needs = { texts: new Set(), counts: new Set(), tags: new Set(), selects: new Map() }): Needs {
  for (const part of parts) {
    if (part.type === 1) needs.texts.add(part.value);
    if (part.type >= 2 && part.type <= 4) needs.counts.add(part.value);
    if (part.type === 5) needs.selects.set(part.value, [...(needs.selects.get(part.value) ?? []), ...Object.keys(part.options ?? {})]);
    if (part.type === 6) needs.counts.add(part.value);
    if (part.type === 8) needs.tags.add(part.value);
    if (part.children) needsOf(part.children, needs);
    for (const option of Object.values(part.options ?? {})) needsOf(option.value, needs);
  }
  return needs;
}

/** Every set of values one message is tried with. */
function* valuesOf(needs: Needs): Generator<Values | undefined> {
  yield undefined;
  yield {};
  const selects = [...needs.selects].map(([name, keys]) => [name, [...new Set(keys), "never heard of", undefined, 0]] as const);
  // Every choice of every `select` with every other one; a message has at most a handful.
  let choices: Values[] = [{}];
  for (const [name, keys] of selects) choices = choices.flatMap((choice) => keys.map((key) => ({ ...choice, [name]: key })));
  const rounds = Math.max(needs.counts.size ? COUNTS.length : 1, needs.texts.size ? TEXTS.length : 1, needs.tags.size ? TAGS.length : 1);
  const pick = (list: readonly unknown[], at: number) => list[at % list.length];
  for (const choice of choices) {
    for (let round = 0; round < rounds; round += 1) {
      const values: Values = { ...choice };
      // Each further value of a message starts one further on, so two of them are not always of one kind.
      for (const [index, name] of [...needs.texts].entries()) values[name] = pick(TEXTS, round + index);
      for (const [index, name] of [...needs.counts].entries()) values[name] = pick(COUNTS, round + index);
      for (const name of needs.tags) values[name] = pick(TAGS, round);
      yield values;
    }
  }
  // Each value left out once, the others in place.
  const whole: Values = { ...choices[0] };
  for (const name of needs.texts) whole[name] = "Mara";
  for (const name of needs.counts) whole[name] = 2;
  for (const name of needs.tags) whole[name] = TAGS[0];
  for (const name of Object.keys(whole)) yield Object.fromEntries(Object.entries(whole).filter(([key]) => key !== name));
}

/** Every message under `node` through both formatters: one line for each that differs, its key first. */
function compare(locale: string, node: unknown) {
  const options = optionsFor(locale);
  const different: string[] = [];
  let messages = 0;
  let runs = 0;
  for (const [key, message] of strings(node)) {
    messages += 1;
    let parts: Part[];
    try {
      parts = new IntlMessageFormat(message, locale).getAst();
    } catch (error) {
      // Broken for the server as well (a brace that never closes): the page would show the key, whoever formats it.
      different.push(`${key}: next-intl cannot read it (${String(error)})`);
      continue;
    }
    for (const values of valuesOf(needsOf(parts))) {
      runs += 1;
      const server = outcome(formatOnServer, key, message, values, options);
      const browser = outcome(formatInBrowser, key, message, values, options);
      if (same(server, browser)) continue;
      different.push(`${key}: ${String(server)} | ${String(browser)} | ${Object.entries(values ?? {}).map(([name, value]) => `${name}=${String(value)}`).join(", ")}`);
      break; // once per message is enough to find it
    }
  }
  return { different, messages, runs };
}

describe("the browser's message formatter says what next-intl's says (ADR 0137)", () => {
  for (const locale of LOCALES) {
    it(`for every message of ${locale}.json and every value`, { timeout: 120_000 }, () => {
      const { different, messages, runs } = compare(locale, CATALOGUE[locale]);
      expect(different).toEqual([]);
      expect(messages).toBeGreaterThan(6000);
      expect(runs).toBeGreaterThan(messages * 2);
    });
  }

  it("names the key of every message one of the two cannot read, and reads on after it", () => {
    const { different, messages } = compare("de", {
      dialog: { close: "Schließen {name", hello: "Hallo {name}!", brace: "{a-b} fehlt", tag: "<b>{name}</i>" },
      prices: ["{price, number, ::currency/EUR}", "{price} im Monat"],
      quote: "zwei '' Striche, {name}",
    });
    expect(messages).toBe(7);
    expect(different.map((line) => line.slice(0, line.indexOf(":")))).toEqual(["dialog.close", "dialog.brace", "dialog.tag", "prices.0", "quote"]);
  });

  /** Each message with good values, so both really format it. */
  const both = (message: string, values: Values | undefined, locale = "de") => {
    const options = optionsFor(locale);
    const browser = formatInBrowser("a.key", message, values, options);
    expect(browser).toEqual(formatOnServer("a.key", message, values, options));
    return browser;
  };

  it("reads nested choices, the number sign and tags where they stand", () => {
    const message = "{who, select, team {<b>{n, plural, =0 {niemand} one {# Person} other {# Personen}}</b> (#)} other {nur {name}}}";
    expect(both(message, { who: "team", n: 1200, b: (chunks: unknown) => `*${String(chunks)}*` })).toBe("*1.200 Personen* (#)");
    expect(both(message, { who: "team", n: 0, b: (chunks: unknown) => `*${String(chunks)}*` })).toBe("*niemand* (#)");
    expect(both(message, { who: "?", name: "Kim" })).toBe("nur Kim");
    expect(both("{n, plural, one {<i>#</i> Tag} other {<i>#</i> Tage}} & 5 < 6", { n: 3, i: (chunks: unknown) => chunks })).toBe("3 Tage & 5 < 6");
    expect(both("{n, plural, two {يومان} few {# أيام} other {# يوم}}", { n: 2 }, "ar")).toBe("يومان");
  });

  it("leaves a value as it is: its braces, tags and quotes are text", () => {
    expect(both("Hallo {name}!", { name: "<b>{x}</b> '#'" })).toBe("Hallo <b>{x}</b> '#'!");
  });

  it("refuses what it does not know, so the catalogue test above finds it", () => {
    const refused = [
      "Um {when, time, short} Uhr",
      "Am {when, date, long}",
      "{price, number, ::currency/EUR}",
      "{n, selectordinal, one {#st} other {#th}}",
      "{n, plural, offset:1 one {# andere} other {# andere}}",
      "'{name}' bleibt stehen, {name}",
      "zwei '' Striche, {name}",
      "'<b>' {name}",
      "a '> b {name}",
      "Zeile<br/>{name}",
      "{name",
      "<b>{name}",
      "<b>{name}</i>",
      "<b>{name}}/b>",
      "{name}}",
      "{}",
      "{n, plural, one {# Tag}}",
      "{who, select, team {wir}}",
    ];
    const values = { name: "Kim", n: 1, when: DAY, price: 5, who: "team", b: String, br: String };
    for (const message of refused) expect(() => formatInBrowser("a.key", message, values, optionsFor("de")), message).toThrow();
  });

  it("says a forgotten value while developing, and shows the message as it stands once live", async () => {
    const formatWhileDeveloping = (await load(fileFor("development"))).default as Format;
    const message = "Hallo {name}!";
    expect(formatOnServer("a.key", message, undefined, optionsFor("de"))).toBe(message);
    expect(formatInBrowser("a.key", message, undefined, optionsFor("de"))).toBe(message);
    vi.stubEnv("NODE_ENV", "development");
    try {
      for (const format of [formatWhileDeveloping, formatInBrowser as Format]) {
        expect(() => format("a.key", message, undefined, optionsFor("de"))).toThrow();
        expect(format("a.key", "Hallo!", undefined, optionsFor("de"))).toBe("Hallo!");
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("fails on a list or a group of messages, and keeps `t.raw`", () => {
    for (const message of [["a", "b"], { a: "b" }]) {
      expect(() => formatInBrowser("a.key", message, undefined, optionsFor("de"))).toThrow();
      expect(() => formatOnServer("a.key", message, undefined, optionsFor("de"))).toThrow();
    }
    expect(formatInBrowser.raw).toBe(formatOnServer.raw);
  });
});
