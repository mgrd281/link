import { readdirSync } from "node:fs";
import path from "node:path";

import { isUsernameFormat, RESERVED_USERNAMES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { creatorKeyPath } from "./creator-key";
import {
  acceptedLanguages,
  creatorKey,
  creatorKeys,
  creatorPath,
  creatorTarget,
  localizedCreatorPath,
  readCreatorKey,
  shownLanguage,
  withCreatorKey,
} from "./creator-language";
import { creatorRewrite } from "./creator-path";

describe("the visitor's languages (Accept-Language)", () => {
  it("are read in order of quality, then in the order sent", () => {
    expect(acceptedLanguages("en-US,en;q=0.9,de;q=0.8", 3)).toEqual(["en", "de"]);
    expect(acceptedLanguages("de;q=0.5, ar;q=0.9, en;q=0.9", 3)).toEqual(["ar", "en", "de"]);
    expect(acceptedLanguages("fr-CH, fr;q=0.9, en;q=0.8, de;q=0.7, *;q=0.5", 3)).toEqual(["en", "de"]);
  });

  it("fold a region into its language: ar-EG is Arabic, en-GB English", () => {
    expect(acceptedLanguages("ar-EG")).toEqual(["ar"]);
    expect(acceptedLanguages("EN-gb,de-AT;q=0.4")).toEqual(["en", "de"]);
    // The better of two entries counts: "de;q=0.2, de-CH" ranks German first.
    expect(acceptedLanguages("en;q=0.5, de;q=0.2, de-CH")).toEqual(["de", "en"]);
  });

  it("leave out what is refused, unknown or broken", () => {
    expect(acceptedLanguages("de;q=0, en")).toEqual(["en"]);
    expect(acceptedLanguages("fr, es, *")).toEqual([]);
    expect(acceptedLanguages("de;q=2, en;q=abc, ar;q=0.7")).toEqual(["ar"]);
    expect(acceptedLanguages("")).toEqual([]);
    expect(acceptedLanguages(null)).toEqual([]);
    expect(acceptedLanguages(undefined)).toEqual([]);
  });

  it("keep two by default (a page's third language never changes the choice) and read a long header only so far", () => {
    expect(acceptedLanguages("ar, en, de")).toEqual(["ar", "en"]);
    expect(acceptedLanguages(`${"x-foo, ".repeat(200)}en`)).toEqual([]);
  });
});

describe("a creator route's key", () => {
  it("is the name alone, the name and a language, or the name and the visitor's ranking", () => {
    expect(creatorKey("mila", { kind: "accept", ranking: [] })).toBe("mila");
    expect(creatorKey("mila", { kind: "fixed", language: "en" })).toBe("mila~en");
    expect(creatorKey("mila", { kind: "accept", ranking: ["ar", "en"] })).toBe("mila~~ar-en");
  });

  it("reads back what it wrote and nothing else", () => {
    for (const key of creatorKeys("mila-aurel")) {
      const read = readCreatorKey(key);
      expect(read, key).not.toBeNull();
      expect(creatorKey(read!.username, read!.ask)).toBe(key);
    }
    expect(readCreatorKey("mila%7E%7Een-de")).toEqual({ username: "mila", ask: { kind: "accept", ranking: ["en", "de"] } });
    for (const key of ["mila~fr", "mila~~", "mila~~en-en", "mila~~en-de-ar", "mila~~fr", "Mila~en", "mi~en", "mila~en~de", "mila~"]) expect(readCreatorKey(key), key).toBeNull();
  });

  it("has thirteen forms per name, all different", () => {
    const keys = creatorKeys("mila");
    expect(keys).toHaveLength(13);
    expect(new Set(keys).size).toBe(13);
  });

  it("goes after the name in an internal path", () => {
    expect(withCreatorKey("/u/mila", { kind: "fixed", language: "ar" })).toBe("/u/mila~ar");
    expect(withCreatorKey("/u/mila/hafenlicht", { kind: "accept", ranking: ["en"] })).toBe("/u/mila~~en/hafenlicht");
    expect(withCreatorKey("/u/mila/media-kit", { kind: "accept", ranking: [] })).toBe("/u/mila/media-kit");
  });
});

describe("the language a page is shown in", () => {
  const three = ["de", "en", "ar"] as const;

  it("at its own address: that language, if the page has a second one and this is one of them", () => {
    expect(shownLanguage(three, { kind: "fixed", language: "ar" })).toBe("ar");
    expect(shownLanguage(["de", "en"], { kind: "fixed", language: "ar" })).toBeNull();
    expect(shownLanguage(["de"], { kind: "fixed", language: "de" })).toBeNull();
  });

  it("at the plain address: the visitor's first the page has, else its main language", () => {
    expect(shownLanguage(["de", "en"], { kind: "accept", ranking: ["en", "de"] })).toBe("en");
    expect(shownLanguage(["de", "en"], { kind: "accept", ranking: ["ar", "en"] })).toBe("en");
    expect(shownLanguage(["en", "ar"], { kind: "accept", ranking: ["de"] })).toBe("en");
    expect(shownLanguage(["ar", "de"], { kind: "accept", ranking: [] })).toBe("ar");
    expect(shownLanguage(["de"], { kind: "accept", ranking: ["en"] })).toBe("de");
  });

  it("is the same with the visitor's first two as with all three (why two are enough)", () => {
    const rankings = [
      ["de", "en", "ar"],
      ["de", "ar", "en"],
      ["en", "de", "ar"],
      ["en", "ar", "de"],
      ["ar", "de", "en"],
      ["ar", "en", "de"],
    ] as const;
    const pages = [["de"], ["de", "en"], ["de", "ar"], ["en", "de"], ["ar", "en"], ["de", "en", "ar"], ["ar", "de", "en"]] as const;
    for (const ranking of rankings) {
      for (const page of pages) {
        expect(shownLanguage(page, { kind: "accept", ranking: ranking.slice(0, 2) })).toBe(shownLanguage(page, { kind: "accept", ranking: [...ranking] }));
      }
    }
  });
});

describe("a page's address in a language", () => {
  it("is /<language>/<name>, with its projects and media kit under it", () => {
    expect(localizedCreatorPath("/en/mila")).toEqual({ language: "en", path: "/mila" });
    expect(localizedCreatorPath("/ar/mila/hafenlicht")).toEqual({ language: "ar", path: "/mila/hafenlicht" });
    expect(localizedCreatorPath("/de/mila/media-kit/")).toEqual({ language: "de", path: "/mila/media-kit/" });
    expect(creatorPath("mila", "en")).toBe("/en/mila");
    expect(creatorPath("mila", null)).toBe("/mila");
  });

  it("is never a site route, a file of the language's folder or another language", () => {
    for (const path of ["/fr/mila", "/en", "/en/", "/en/a/b/c", "/mila/en", "/en/opengraph-image", "/ar/opengraph-image-1x2y3z"]) expect(localizedCreatorPath(path), path).toBeNull();
    for (const route of ["/en/hilfe", "/de/app", "/en/templates", "/ar/p/mila", "/de/app/links", "/en/i/abc"]) {
      const localized = localizedCreatorPath(route);
      expect(localized === null || creatorRewrite(localized.path, true) === null, route).toBe(true);
    }
  });

  it("cannot meet a route of the site: every first-level route under a language is reserved or no name at all", () => {
    const routes = readdirSync(path.resolve(import.meta.dirname, "../app/[locale]"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("(") && !entry.name.startsWith("["))
      .map((entry) => entry.name);
    expect(routes.length).toBeGreaterThan(10);
    for (const route of routes) expect(RESERVED_USERNAMES.has(route) || !isUsernameFormat(route), route).toBe(true);
  });

  it("leads the proxy to the language's own route, the plain address to the visitor's ranking", () => {
    expect(creatorTarget("/u/mila", "en", "ar")).toEqual({ path: "/u/mila~en", vary: false });
    expect(creatorTarget("/u/mila/hafenlicht", "ar", null)).toEqual({ path: "/u/mila~ar/hafenlicht", vary: false });
    expect(creatorTarget("/u/mila", null, "ar-EG,ar;q=0.9,en;q=0.8")).toEqual({ path: "/u/mila~~ar-en", vary: true });
    expect(creatorTarget("/u/mila/media-kit", null, null)).toEqual({ path: "/u/mila/media-kit", vary: true });
  });

  it("leaves the application's PDFs as they are, with no language address", () => {
    expect(creatorTarget("/u/mila/cv", null, "en")).toEqual({ path: "/u/mila/cv", vary: false });
    expect(creatorTarget("/u/mila/letter", "en", "en")).toBeNull();
  });
});

describe("creatorKeyPath (the not-found pages' way back)", () => {
  it("leads every key back to the address it came from: a language's own, else the plain one", () => {
    for (const key of creatorKeys("mila-aurel")) {
      const read = readCreatorKey(key);
      const expected = read?.ask.kind === "fixed" ? creatorPath("mila-aurel", read.ask.language) : "/mila-aurel";
      expect(creatorKeyPath(key), key).toBe(expected);
      expect(creatorKeyPath(encodeURIComponent(key)), key).toBe(expected);
    }
    expect(creatorKeyPath("mila~fr")).toBe("/mila");
    expect(creatorKeyPath("mila%E0%A4%A")).toBe("/mila%E0%A4%A");
  });
});
