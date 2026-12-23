import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { pricingValues } from "@/features/marketing/pricing";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";
import { PARTS } from "../../code/d3-home/words.mjs";

const FILES = { de, en, ar } as const;
const leaves = (value: unknown, path: string): [string, string][] =>
  typeof value === "string" ? [[path, value]] : value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => leaves(v, `${path}.${k}`)) : [];
const at = (o: unknown, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);

describe("D3 words", () => {
  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: every new sentence formats with the prices and leaves no tag or value open`, () => {
      const t = createTranslator({ locale, messages: FILES[locale], onError: (e) => { throw e; } }) as any;
      const keys = Object.values(PARTS).flatMap((p) => Object.entries(p as Record<string, unknown>).filter(([, w]) => w !== null).map(([k]) => k));
      const all = keys.flatMap((k) => leaves(at(FILES[locale], k), k));
      expect(all.length).toBeGreaterThan(60);
      for (const [key] of all) for (const vat of ["standard19", "kleinunternehmer"]) {
        const text = t.markup(key, { ...pricingValues(locale), vat, bdi: (c: string) => c });
        expect(text, key).not.toMatch(/[{}<>]/);
        if (locale === "ar") { expect(text, key).toMatch(/[\u0600-\u06ff]/); expect(text, key).not.toMatch(/[\u0660-\u0669]/); }
      }
      if (locale === "ar") for (const [key, raw] of all) if (!key.includes(".meta.") && key !== "sitePages.pricing.title") expect(raw.replace(/<bdi>.*?<\/bdi>/g, "").replace(/\{vat, select, standard19 \{/g, "").replace(/other \{\}\}|\{\w+\}/g, ""), key).not.toMatch(/[A-Za-z]/);
    });
  }
  it("the same shape in the three files", () => {
    const keys = (o: unknown) => leaves(o, "").map(([k]) => k).sort();
    expect(keys(en)).toEqual(keys(de)); expect(keys(ar)).toEqual(keys(de));
  });
});
