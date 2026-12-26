import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { avv, AVV_NOT_OPEN } from "./avv";
import { AVV_NEWEST, AVV_VERSIONS, avvHref, bookingTermsHref, isAvvVersion, type AvvVersion } from "./avv-versions";
import type { LegalBlock } from "./blocks";
import { bookingTerms } from "./booking-terms";
import { COMPANY } from "./company";

const textOf = (doc: readonly LegalBlock[]): string => doc.map((block) => (block.kind === "list" ? block.items.join("\n") : block.kind === "lines" ? block.lines.join("\n") : block.text)).join("\n");

/** The text of each version as it went on the site: the contract, then the part "Terminbuchung" of the AGB. Never change a line here, add one. */
const PUBLISHED: Readonly<Record<AvvVersion, string>> = {
  "2026-12-25": "a6c9c4cc36b5798179da1c9b9c6d5f1d91d442a6cb8c78b11fcab16d0fcaf37f",
  "2027-01-15": "b3eb075ba67482369f11f0755e906b685cd62d0f400f83bd8cbcfdeb31405b2b",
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

  it("has an address of its own for each version of the contract and of the AGB part, in every language", () => {
    const addresses = AVV_VERSIONS.flatMap((version) => [avvHref(version), ...["de", "en", "ar"].map((locale) => bookingTermsHref(locale, version))]);
    expect(addresses.slice(-4)).toEqual([`/avv/${AVV_NEWEST}`, `/de/agb/terminbuchung/${AVV_NEWEST}`, `/en/agb/terminbuchung/${AVV_NEWEST}`, `/ar/agb/terminbuchung/${AVV_NEWEST}`]);
    expect(new Set(addresses).size).toBe(4 * AVV_VERSIONS.length);
  });

  it("forbids paid services with a right to withdraw in the version that had no way to withdraw, and in no later one", () => {
    const ban = "dürfen Sie Verbrauchern deshalb zurzeit nicht über die Terminbuchung anbieten";
    expect(AVV_VERSIONS.filter((version) => textOf(bookingTerms(version)).includes(ban))).toEqual(["2026-12-25"]);
  });

  it("says since 2027-01-15 who takes a withdrawal, what happens to it and how long both proofs stay", () => {
    const [contract, terms] = [textOf(avv("2027-01-15")), textOf(bookingTerms("2027-01-15"))];
    for (const words of [
      "Sie weisen uns auch an, Widerrufe Ihrer Besucher für Sie entgegenzunehmen, den Eingang zu bestätigen, sie an Sie weiterzugeben",
      "Nachweise über bezahlte Buchungen: 13 Monate nach Vertragsschluss; Widerrufe: 13 Monate nach Eingang.",
      "behalten wir dann ohne Namen und E-Mail-Adresse Ihrer Besucher bis zu ihrer Frist",
      // What § 10 calls Linkyo's own is on § 1's list of it.
      "Nachweise über bezahlte Buchungen und Widerrufe, nachdem Sie Ihr Konto gelöscht haben (§ 10), und Widerrufe, die wir keinem Creator zuordnen können;",
    ])
      expect(contract).toContain(words);
    for (const words of [
      "Für bezahlte Leistungen brauchen Sie dort auch eine Telefonnummer.",
      "Online buchbar sind nur Leistungen mit festem Preis und kostenlose Leistungen.",
      "Diese Funktion stellen wir für Sie bereit, solange ein Widerruf möglich ist, auch wenn Sie keine Buchungen mehr annehmen.",
      "Solange ein Verbraucher den Vertrag widerrufen kann, verlangen Sie für eine Absage keine Gebühr.",
      // The limit against guessing (booking_withdraw), which leaves only the personal link sure.
      "ordnen wir zum Schutz vor Missbrauch einen Widerruf ohne diesen Link keiner Buchung zu: Dann geben wir ihn nur an Sie weiter, und den Termin sagen Sie selbst ab.",
      "Ob der Widerruf wirksam ist, prüfen wir nicht.",
      // An exception (§ 312g (2) BGB) has no notice to show.
      "Ihre Angaben aus dem Impressum und, wo ein Widerrufsrecht gilt, die Widerrufsbelehrung und das Muster-Widerrufsformular.",
    ])
      expect(terms).toContain(words);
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
