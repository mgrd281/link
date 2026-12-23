import { describe, expect, it } from "vitest";

import de from "./de.json";
import en from "./en.json";

/**
 * A browser may break a line after a hyphen or a dash, so a phone showed "E-" at the end of one line and "Mail-Adresse" on
 * the next (review of D3, S11). The website keeps such words together with a word joiner (U+2060); Inter has no glyph for
 * the non-breaking hyphen U+2011. A range of characters is written out ("3 bis 30 Zeichen").
 */
const texts = (node: unknown, path = ""): [string, string][] =>
  typeof node === "string" ? [[path, node]] : typeof node === "object" && node !== null ? Object.entries(node).flatMap(([key, value]) => texts(value, path ? `${path}.${key}` : key)) : [];

describe("lines on the website break between words", () => {
  it("keeps E-Mail and Link-Seite on one line in the German words of the website", () => {
    // Search engines' descriptions, a field's placeholder and the help's extra search words never break a line.
    const visible = [...texts(de.marketing, "marketing"), ...texts(de.sitePages, "sitePages"), ...texts(de.help.articles, "help.articles")].filter(([path]) => !/\.meta\.|\.placeholder$|\.words$|^sitePages\.signup\.description$/.test(path));
    expect(visible.filter(([, text]) => /\bE-Mail|\bLink-Seite/.test(text)).map(([path]) => path)).toEqual([]);
    expect(texts(de.marketing).some(([, text]) => text.includes("E-\u2060Mail"))).toBe(true);
  });

  it("writes the length of an address out, on the website and in sign-up", () => {
    for (const messages of [de, en]) {
      const loose = [...texts(messages.marketing, "marketing"), ...texts(messages.auth, "auth")].filter(([, text]) => /\d–\d+ (Zeichen|characters)/.test(text));
      expect(loose.map(([path]) => path)).toEqual([]);
    }
  });
});
