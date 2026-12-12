import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/**
 * Settings › KI-Assistenten, the consent screen and the review (ADR 0126) in three languages. In Arabic every Latin
 * name (Linkyo, MCP, Claude, ChatGPT) sits inside <bdi>, the rule `features/admin/arabic-bdi.test.ts` sets; an
 * assistant's own name and a block's title come in through a placeholder inside <bdi>, the @handle and the address
 * the browser returns to inside <ltr> (a left-to-right <bdi>, connect-screen.test.tsx). Every key that carries markup
 * in any language is read with t.rich: a plain t() would print the key instead.
 */

interface Tree {
  [key: string]: Tree | string;
}

const strings = (tree: Tree | string, prefix: string): [string, string][] =>
  typeof tree === "string" ? [[prefix, tree]] : Object.entries(tree).flatMap(([key, value]) => strings(value, `${prefix}.${key}`));

const FILES = { de, en, ar } as const;
const assistants = (locale: keyof typeof FILES) => strings(FILES[locale].app.assistants, "app.assistants");

/** The literal text outside <bdi> and <ltr>, without placeholders and plural arguments. */
const plain = (message: string) =>
  message
    .replace(/<(bdi|ltr)>[\s\S]*?<\/\1>/g, "")
    .replace(/\{\s*\w+\s*,\s*plural\s*,/g, "")
    .replace(/\b(zero|one|two|few|many|other)\s*\{/g, "")
    .replace(/\{\w+\}/g, "");

describe("the AI assistants texts", () => {
  it("isolate every Latin name in the Arabic texts", () => {
    const offenders = assistants("ar")
      .filter(([, message]) => /[A-Za-z]/.test(plain(message)))
      .map(([key, message]) => `${key}: ${message}`);
    expect(offenders).toEqual([]);
  });

  it("name an assistant only inside <bdi> wherever its name is a placeholder of rich text", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      for (const [key, message] of assistants(locale)) {
        if (!/<(bdi|ltr)>/.test(message)) continue;
        // Every placeholder of a tagged message is inside the tag: the name keeps its own direction.
        expect(plain(message), `${locale} ${key}`).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it("are read with t.rich wherever a language has markup in them (a plain t() prints the key)", () => {
    const tagged = new Set((["de", "en", "ar"] as const).flatMap((locale) => assistants(locale).filter(([, message]) => /<\w+>/.test(message)).map(([key]) => key)));
    const screens = [
      ["assistants-screen.tsx", "app.assistants"],
      ["connect-screen.tsx", "app.assistants.consent"],
      ["suggestion-screen.tsx", "app.assistants.review"],
    ] as const;
    const plainCalls: string[] = [];
    for (const [file, namespace] of screens) {
      const source = readFileSync(path.join(__dirname, file), "utf8");
      for (const [, key] of source.matchAll(/\bt\("([\w.]+)"/g)) if (key && tagged.has(`${namespace}.${key}`)) plainCalls.push(`${file}: ${key}`);
    }
    expect(plainCalls).toEqual([]);
    // The ones the review named carry the tag in every language.
    for (const key of ["suggestions.from", "consent.ask", "review.title", "review.ops.add", "review.ops.update", "review.ops.remove"]) {
      for (const locale of ["de", "en", "ar"] as const) expect(new Map(assistants(locale)).get(`app.assistants.${key}`), `${locale} ${key}`).toContain("<bdi>");
    }
  });

  it("set the @handle and the address the browser returns to left to right in every language", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const consent = FILES[locale].app.assistants.consent;
      expect(consent.ask, locale).toContain("<ltr>{account}</ltr>");
      expect(consent.returns, locale).toContain("<ltr>{host}</ltr>");
    }
  });

  it("say in every language that nothing goes live without the creator", () => {
    expect(de.app.assistants.lead).toContain("live geht nur, was du hier übernimmst");
    expect(en.app.assistants.lead).toContain("only what you apply here goes live");
    expect(ar.app.assistants.lead).toContain("ولا يُنشر إلا ما تطبّقه أنت هنا");
    for (const locale of ["de", "en", "ar"] as const) {
      const consent = FILES[locale].app.assistants.consent;
      expect(consent.never.length, locale).toBeGreaterThan(0);
      expect(consent.warning.length, locale).toBeGreaterThan(0);
    }
  });
});
