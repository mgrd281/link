import { describe, expect, it } from "vitest";

import { LOOKS } from "@/features/examples/looks";
import { routing } from "@/i18n/routing";

import { EXAMPLE_SHOTS, STRIP } from "./examples";

describe("the home page's strip of example pages", () => {
  it("shows sixteen pages with a picture in every language, none twice, the first six in the visitor's own", () => {
    for (const locale of routing.locales) {
      const strip = STRIP[locale];
      expect(strip, locale).toHaveLength(16);
      expect(new Set(strip).size, locale).toBe(16);
      for (const slug of strip) expect(EXAMPLE_SHOTS[slug], slug).toBeDefined();
      for (const slug of strip.slice(0, 6)) expect(LOOKS[slug].locale, `${locale}: ${slug}`).toBe(locale);
    }
  });
});
