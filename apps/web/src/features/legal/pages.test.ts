import { createTranslator } from "next-intl";
import type { ComponentProps, ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { AVV_VERSIONS } from "./avv-versions";
import { BOOKING_TERMS_NOT_OPEN, bookingTerms } from "./booking-terms";

const MESSAGES = { de, en, ar } as const;
type Lang = keyof typeof MESSAGES;
const LANGS = ["de", "en", "ar"] as const;

/** The two switches these pages read, set per test. */
const flags = vi.hoisted(() => ({ bookings: true, payments: true }));
vi.mock("@/lib/flags", async (importOriginal) => {
  const real = await importOriginal<object>();
  return Object.defineProperties(
    { ...real },
    { bookingsEnabled: { get: () => flags.bookings, enumerable: true }, paymentsEnabled: { get: () => flags.payments, enumerable: true } },
  );
});
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getTranslations: ({ locale, namespace }: { locale: Lang; namespace: string }) =>
    Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "legal" })),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
// The form is an island of its own (e2e/contracts-app.spec.ts).
vi.mock("./withdraw-form", () => ({ WithdrawForm: () => null }));
vi.mock("@/features/payments/test-banner", () => ({ TestBanner: () => null }));

const terms = await import("@/app/[locale]/(legal)/agb/terminbuchung/[version]/page");
const { default: WithdrawPage } = await import("@/app/[locale]/(legal)/widerruf/page");

const { LegalPage } = await import("./legal-page");

const at = (locale: Lang, version: string) => ({ params: Promise.resolve({ locale, version }) });

/** The page's HTML: it is one LegalPage, which reads its own words. */
async function termsHtml(locale: Lang, version: string): Promise<string> {
  const page = (await terms.default(at(locale, version))) as ReactElement<ComponentProps<typeof LegalPage>>;
  return renderToStaticMarkup(await LegalPage(page.props));
}

beforeEach(() => {
  flags.bookings = true;
  flags.payments = true;
});

describe("/agb/terminbuchung/[version]", () => {
  it("exists for every version of the contract and for nothing else", async () => {
    expect(terms.dynamicParams).toBe(false);
    expect(terms.generateStaticParams()).toEqual(AVV_VERSIONS.map((version) => ({ version })));
    for (const version of ["2026-12-20", "x", "constructor"]) {
      await expect(terms.default(at("de", version)), version).rejects.toThrow("not found");
      await expect(terms.generateMetadata(at("de", version)), version).rejects.toThrow("not found");
    }
  });

  it("shows the part of that version alone, the way to the whole AGB and, while bookings are off, that they are not open", async () => {
    for (const locale of LANGS)
      for (const version of AVV_VERSIONS) {
        const html = await termsHtml(locale, version);
        const blocks = bookingTerms(version);
        const last = blocks.at(-1);
        expect(html).toContain(`Fassung ${version}, dieselbe wie beim Vertrag zur Auftragsverarbeitung.`);
        expect(html).toContain(last?.kind === "p" ? last.text.slice(0, 60) : "-");
        expect(html).not.toContain("§ 1 Geltungsbereich");
        expect(html).toContain(MESSAGES[locale].legal.titles.bookingTerms);
        expect(html).toMatch(new RegExp(`<a href="/${locale}/agb"[^>]*>${MESSAGES[locale].legal.wholeTerms}</a>`));
        expect(html).not.toContain(BOOKING_TERMS_NOT_OPEN);
      }
    flags.bookings = false;
    expect(await termsHtml("de", AVV_VERSIONS[0])).toContain(BOOKING_TERMS_NOT_OPEN);
  });
});

describe("/widerruf", () => {
  it("leads whoever booked an appointment to the creator's withdrawal, while there are bookings", async () => {
    for (const locale of LANGS) {
      const html = renderToStaticMarkup(await WithdrawPage(at(locale, "")));
      expect(html).toMatch(new RegExp(`<a href="/${locale}/termin\\?widerruf="[^>]*>${MESSAGES[locale].legal.withdraw.appointment.replace("?", "\\?")}</a>`));
    }
    flags.bookings = false;
    expect(renderToStaticMarkup(await WithdrawPage(at("de", "")))).not.toContain("/termin");
    flags.payments = false;
    await expect(WithdrawPage(at("de", ""))).rejects.toThrow("not found");
  });
});
