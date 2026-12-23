import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { templatePreview, TEMPLATE_PREVIEWS } from "./template-previews";

const ASSETS = path.resolve(import.meta.dirname, "../../../assets/templates");

/** Shown in German in every language: this one's picture is another tool's (scripts/capture-example-shots.mjs). */
const GERMAN_ONLY = "atelier";
const LANGUAGES = ["en", "ar"] as const;
const translated = TEMPLATE_IDS.filter((id) => id !== GERMAN_ONLY);
const files = [...TEMPLATE_IDS.map((id) => `${id}.webp`), ...translated.flatMap((id) => LANGUAGES.map((locale) => `${id}.${locale}.webp`))];

describe("template previews", () => {
  it("has a captured first screen for every template, in German, English and Arabic, and nothing else", () => {
    const missing = files.filter((file) => !existsSync(path.join(ASSETS, file)));
    expect(missing, "capture with: node scripts/capture-example-shots.mjs template:<id> template:<id>:en template:<id>:ar, then import it in template-previews.ts").toEqual([]);
    expect(TEMPLATE_IDS.filter((id) => !TEMPLATE_PREVIEWS[id])).toEqual([]);
    expect(readdirSync(ASSETS).filter((file) => file.endsWith(".webp")).sort()).toEqual([...files].sort());
  });

  it("answers the picture in the reader's language, and the German one where there is none", () => {
    for (const id of TEMPLATE_IDS) {
      const german = templatePreview(id, "de");
      expect(german, id).toBeDefined();
      expect(german, id).toBe(TEMPLATE_PREVIEWS[id]);
      for (const locale of LANGUAGES) {
        const picture = templatePreview(id, locale);
        expect(picture, `${id} ${locale}`).toBeDefined();
        if (id === GERMAN_ONLY) expect(picture, `${id} ${locale}`).toBe(german);
        else expect(picture, `${id} ${locale}`).not.toBe(german);
      }
      expect(templatePreview(id, "fr"), id).toBe(german);
    }
  });

  it("are WebP files of a sensible size", () => {
    for (const file of files) {
      const bytes = readFileSync(path.join(ASSETS, file));
      // "RIFF" … "WEBP"
      expect(bytes.subarray(0, 4).toString("latin1"), file).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("latin1"), file).toBe("WEBP");
      expect(bytes.length, file).toBeLessThan(120_000);
    }
  });
});
