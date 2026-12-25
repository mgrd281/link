import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { avv, AVV_NOT_OPEN } from "./avv";
import { AVV_NEWEST, AVV_VERSIONS, avvHref, isAvvVersion, type AvvVersion } from "./avv-versions";
import type { LegalBlock } from "./blocks";
import { bookingTerms } from "./booking-terms";
import { COMPANY } from "./company";

const textOf = (doc: readonly LegalBlock[]): string => doc.map((block) => (block.kind === "list" ? block.items.join("\n") : block.kind === "lines" ? block.lines.join("\n") : block.text)).join("\n");

/** The text of each version as it went on the site: the contract, then the part "Terminbuchung" of the AGB. Never change a line here, add one. */
const PUBLISHED: Readonly<Partial<Record<AvvVersion, string>>> = {
  "2026-12-25": "a6c9c4cc36b5798179da1c9b9c6d5f1d91d442a6cb8c78b11fcab16d0fcaf37f",
};

describe("the contract for data processing (/avv, ADR 0142)", () => {
  it.each([...AVV_VERSIONS])("version %s has the text it was published with", (version) => {
    const hash = createHash("sha256").update(`${textOf(avv(version))}\n---\n${textOf(bookingTerms(version))}`).digest("hex");
    expect(hash, "a published version never changes: add a new one (ADR 0142)").toBe(PUBLISHED[version]);
  });

  it("lists its versions oldest first, and the newest is the last one", () => {
    expect([...AVV_VERSIONS].sort()).toEqual([...AVV_VERSIONS]);
    expect(new Set(AVV_VERSIONS).size).toBe(AVV_VERSIONS.length);
    expect(AVV_NEWEST).toBe(AVV_VERSIONS.at(-1));
    for (const version of AVV_VERSIONS) {
      expect(isAvvVersion(version)).toBe(true);
      expect(avvHref(version)).toBe(`/avv/${version}`);
    }
    // 2026-12-20 is a row of the database that never had a text.
    for (const version of ["2026-12-20", "", "constructor", null, undefined]) expect(isAvvVersion(version), String(version)).toBe(false);
  });

  it("has one version while the part of the AGB has one address: a second needs /agb per version too, step 1 of ADR 0142", () => {
    // The dashboard links /agb#terminbuchung next to the version it offers (features/app/bookings/dpa-terms.tsx).
    expect(AVV_VERSIONS).toHaveLength(1);
  });

  it.each([...AVV_VERSIONS])("version %s names itself first and has every section and annex", (version) => {
    const doc = avv(version);
    expect(doc[0]).toEqual({ kind: "p", text: `Fassung ${version}` });
    const headings = doc.flatMap((block) => (block.kind === "h2" ? [block.text] : []));
    const numbers = headings.flatMap((heading) => /^§ (\d+) \S/.exec(heading)?.[1] ?? []).map(Number);
    expect(numbers.length).toBeGreaterThan(8);
    expect(numbers).toEqual(numbers.map((_, index) => index + 1));
    expect(headings.filter((heading) => heading.startsWith("Anlage")).map((heading) => heading.slice(0, 8))).toEqual(["Anlage 1", "Anlage 2", "Anlage 3"]);
    for (const block of doc) for (const text of block.kind === "list" ? block.items : block.kind === "lines" ? block.lines : [block.text]) expect(text.trim()).toBe(text);
    expect(textOf(doc)).not.toMatch(/\[|\]| {2}|undefined/);
    // The sentence above it while bookings are off is no part of the contract.
    expect(textOf(doc)).not.toContain(AVV_NOT_OPEN);
  });

  it("names us with the company data of company.ts, never written out a second time", () => {
    expect(textOf(avv(AVV_NEWEST))).toContain(`${COMPANY.name}, ${COMPANY.address}, ${COMPANY.email}`);
    for (const file of ["avv.ts", "booking-privacy.ts", "booking-terms.ts"]) {
      const source = readFileSync(path.join(import.meta.dirname, file), "utf8");
      for (const value of Object.values(COMPANY)) expect(source, file).not.toContain(value);
    }
  });
});
