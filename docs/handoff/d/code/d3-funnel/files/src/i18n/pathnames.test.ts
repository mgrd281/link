import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { RESERVED_USERNAMES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { internalPath, localizedSlugRedirects, SITE_PATHNAMES, sitePath } from "./pathnames";
import { routing } from "./routing";

const SRC = path.resolve(import.meta.dirname, "..");
const NAMES = Object.entries(SITE_PATHNAMES);

describe("the addresses of the website's pages", () => {
  it("each has a folder of its German word, a word in every language, and no two pages share one", () => {
    for (const [folder, names] of NAMES) {
      expect(existsSync(path.join(SRC, "app/[locale]", folder, "page.tsx")), folder).toBe(true);
      expect(names.de, folder).toBe(folder);
      expect(Object.keys(names).sort()).toEqual([...routing.locales].sort());
      for (const word of Object.values(names)) expect(word).toMatch(/^\/[a-z]+(?:-[a-z]+)*$/);
    }
    for (const locale of routing.locales) {
      const words = NAMES.map(([, names]) => names[locale]);
      expect(new Set(words).size, locale).toBe(words.length);
    }
  });

  it("no word hides another route, and nobody can take one as a page name", () => {
    const folders = new Set(readdirSync(path.join(SRC, "app/[locale]")));
    for (const [folder, names] of NAMES) {
      for (const word of Object.values(names)) {
        if (word !== folder) expect(folders.has(word.slice(1)), `${word} is a folder too`).toBe(false);
        expect(RESERVED_USERNAMES.has(word.slice(1)), `${word} is reserved`).toBe(true);
      }
    }
  });

  it("sitePath writes the address, with its query and anchor; every other path stays as it is", () => {
    expect(sitePath("de", "/hilfe#statistik")).toBe("/hilfe#statistik");
    expect(sitePath("en", "/hilfe#statistik")).toBe("/help#statistik");
    expect(sitePath("ar", "/sicherheit?x=1#statistik")).toBe("/security?x=1#statistik");
    for (const same of ["", "/", "/#faq", "/templates", "/hilfe/nope", "/app?shared=https%3A%2F%2Fx.example%2F", "mailto:a@b.c", "https://x.example/hilfe"]) expect(sitePath("en", same)).toBe(same);
    expect(sitePath("fr", "/hilfe")).toBe("/hilfe");
  });

  it("internalPath reads it back, from the address and from the folder's name alike (prerender and browser)", () => {
    for (const locale of routing.locales) {
      for (const [folder, names] of NAMES) {
        expect(internalPath(locale, names[locale])).toBe(folder);
        expect(internalPath(locale, folder)).toBe(folder);
      }
      expect(internalPath(locale, "/templates")).toBe("/templates");
    }
  });
});

describe("the redirects to a language's own word", () => {
  const redirects = localizedSlugRedirects();

  it("are permanent, exact, and lead every other language's word to the page's own, in one step", () => {
    const answer = (address: string): string | null => {
      for (const { source, destination } of redirects) {
        const match = new RegExp(`^${source.replace(/:locale\(([^)]+)\)/, "($1)")}$`).exec(address);
        const locale = match?.[1];
        if (locale) return destination.replace(":locale", locale);
      }
      return null;
    };
    expect(new Set(redirects.map(({ permanent }) => permanent))).toEqual(new Set([true]));
    for (const locale of routing.locales) {
      for (const [, names] of NAMES) {
        for (const word of new Set(Object.values(names))) {
          const own = `/${locale}${names[locale]}`;
          expect(answer(`/${locale}${word}`), `/${locale}${word}`).toBe(word === names[locale] ? null : own);
          // Never a chain: where a redirect leads, no redirect starts.
          expect(answer(own)).toBeNull();
          expect(answer(`/${locale}${word}/opengraph-image`)).toBeNull();
        }
      }
    }
  });
});

describe("the source writes these addresses with sitePath", () => {
  /** Where a page's German word may stand in an address: the table itself. */
  const ALLOWED = new Set(["i18n/pathnames.ts"]);
  const files = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return files(file);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
    });
  const slugs = NAMES.map(([folder]) => folder.slice(1)).join("|");
  // An address: href="/hilfe…", href={`/hilfe…`}, push("/hilfe…"), `/${locale}/hilfe…`. Not one: a comment, a table's
  // `href: "/hilfe"` (the page's name; what draws the link writes it with sitePath).
  const RAW = new RegExp(`(?:[hH]ref=\\{?|push\\(|replace\\()["'\`]/(?:${slugs})(?=["'\`#?])|\`/\\$\\{[^}]+\\}/(?:${slugs})(?=[\`#?$])`);

  it("in every component and route", () => {
    const raw = files(SRC)
      .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
      .filter((file) => !ALLOWED.has(file) && RAW.test(readFileSync(path.join(SRC, file), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")));
    expect(raw).toEqual([]);
  });
});
