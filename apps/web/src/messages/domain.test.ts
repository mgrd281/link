import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import ar from "./ar.json";
import de from "./de.json";
import en from "./en.json";

/**
 * Settings › Eigene Domain (ADR 0125): every host, address, record name and example value inside a sentence sits in a
 * `<bdi>` tag, in all three languages. The pane renders the tag as a left-to-right `<bdi>` that moves to the next line
 * whole (domain-screen.tsx), so an Arabic sentence keeps its order and its full stop on its own side, and
 * `www.your-name.com` never breaks at its hyphen.
 */

const FILES = { de, en, ar } as const;
const LOCALES = ["de", "en", "ar"] as const;

/** Values that read left to right: a www, a scheme, a record name, the page's address or the host, a domain, a lone slash. */
const VALUE = [/www/i, /https?:\/\//i, /_linkyo/i, /\{(?:address|host)\}/, /\b[a-z0-9-]+\.(?:com|de|app|net|org)\b/i, /(?:^|\s)\/(?:\s|$)/];

/** Keys whose text is not a sentence: the field's placeholder (an attribute, shown as it would be typed). */
const NOT_SENTENCES = new Set(["placeholder"]);

function leaves(messages: Record<string, unknown>, prefix = ""): [string, string][] {
  return Object.entries(messages).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") return [[path, value] as [string, string]];
    return value && typeof value === "object" ? leaves(value as Record<string, unknown>, path) : [];
  });
}

describe("app.domain: values inside sentences are isolated", () => {
  for (const locale of LOCALES) {
    const domain = leaves(FILES[locale].app.domain).filter(([key]) => !NOT_SENTENCES.has(key));

    it(`${locale}: no host, address, record name or example value outside a <bdi>`, () => {
      const loose = domain.flatMap(([key, text]) => {
        const outside = text.replace(/<bdi>[\s\S]*?<\/bdi>/g, "");
        return VALUE.filter((pattern) => pattern.test(outside)).map((pattern) => `${key}: ${pattern} in "${text}"`);
      });
      expect(loose).toEqual([]);
    });

    it(`${locale}: the examples, the field's hint and the address render inside the tag`, () => {
      const t = createTranslator({ locale, messages: FILES[locale], namespace: "app.domain" });
      const tag = { bdi: (chunks: string) => `[${chunks}]` };
      const example = FILES[locale].app.domain.placeholder;
      expect(t.markup("problems.empty", tag)).toContain(`[${example}]`);
      expect(t.markup("problems.format", tag)).toContain(`[${example}]`);
      expect(t.markup("problems.path", tag)).toContain("[/]");
      expect(t.markup("hint", tag)).toContain("[https://]");
      expect(t.markup("intro", { ...tag, address: "linkyo.app/mila" })).toContain("[linkyo.app/mila]");
      expect(t.markup("removeNote", { ...tag, address: "linkyo.app/mila" })).toContain("[linkyo.app/mila]");
      expect(t.markup("removeBody", { ...tag, host: "www.mila-musik.de", address: "linkyo.app/mila" })).toMatch(/\[www\.mila-musik\.de\][\s\S]*\[linkyo\.app\/mila\]/);
      expect(t.markup("recordsHint", tag)).toContain("[_linkyo.www]");
    });
  }
});
