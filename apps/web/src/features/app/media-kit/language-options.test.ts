import { describe, expect, it } from "vitest";

import { languageOptions } from "./language-options";

describe.each(["de", "en", "ar"] as const)("the kit's list of languages (%s)", (locale) => {
  const options = languageOptions(locale);

  it("offers names, never a bare code, and each name once", () => {
    expect(options.filter(({ code, name }) => name === code)).toEqual([]);
    expect(new Set(options.map(({ name }) => name)).size).toBe(options.length);
  });

  it("still offers the languages people work in", () => {
    expect(options.map(({ code }) => code)).toEqual(expect.arrayContaining(["ar", "de", "en", "es", "fr", "ku", "tr", "uk"]));
    expect(options.length).toBeGreaterThan(120);
  });
});
