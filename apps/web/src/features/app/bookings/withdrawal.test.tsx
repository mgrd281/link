import { createTranslator, NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { AVV_NEWEST } from "@/features/legal/avv-versions";
import { EXCEPTION_LAW } from "@/features/legal/visitor-withdrawal";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { DetailBody } from "./detail-sheet";
import { hasPhone } from "./legal-phone";
import { AcceptGroup } from "./options-pane";
import { PaidNote } from "./paid-note";
import { defaultSettings } from "./read";
import { priceOf, WithdrawalChoice } from "./services-pane";
import { dpaError } from "./setup-sheet";
import type { Agreement, BookingDetail, BookingsState, GateReason, Withdrawal } from "./types";
import { proofWord } from "./ui";
import { WithdrawalRow } from "./withdrawals-card";

/*
 * What the creator sees of the right to withdraw (ADR 0143), drawn in every language: the choice for a paid service with
 * the law's words, what a paid service still waits for and the way to it, a declaration of each kind, and a booking's facts.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("@/features/account/store", () => ({ accountStore: {}, useSignedIn: () => ({ account: { id: "a" }, site: { legal: { name: "", address: "", email: "", phone: "" } } }) }));
vi.mock("./context", () => ({ useBookings: () => ({ client: null, state: null, zone: "Europe/Berlin", locale: "de-DE", now: Date.parse("2027-05-10T07:20:00.000Z"), reminders: false, open: () => undefined, refresh: () => undefined }) }));

const FILES = { de, en, ar } as const;
type Lang = keyof typeof FILES;
const LANGS = ["de", "en", "ar"] as const;
const draw = (lang: Lang, node: ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={lang} messages={FILES[lang]} timeZone="Europe/Berlin">
      {node}
    </NextIntlClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replace(/\s+/g, " ");
const words = (lang: Lang) => createTranslator({ locale: lang, messages: FILES[lang], namespace: "app.bookings" });

describe("whether a paid service's contract can be withdrawn from", () => {
  const choice = (lang: Lang, value: "standard" | "leisure" | "urgent", urgent: boolean) => draw(lang, <WithdrawalChoice law={EXCEPTION_LAW} value={value} urgent={urgent} onValue={() => undefined} />);
  const offered = (html: string) => [...html.matchAll(/<option value="(\w+)"/g)].map((match) => match[1]);

  it("offers the urgent repair only for a paid home visit, or once it was chosen", () => {
    expect(offered(choice("de", "standard", false))).toEqual(["standard", "leisure"]);
    expect(offered(choice("de", "standard", true))).toEqual(["standard", "leisure", "urgent"]);
    expect(offered(choice("de", "urgent", false))).toEqual(["standard", "leisure", "urgent"]);
  });

  it("explains each choice, and shows an exception's law in German with who answers for it", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const standard = choice(lang, "standard", true);
      expect(text(standard), lang).toContain(t("services.withdrawal.standardHint"));
      expect(standard, lang).not.toContain("BGB");
      for (const right of ["leisure", "urgent"] as const) {
        const html = choice(lang, right, true);
        expect(text(html), lang).toContain(t(`services.withdrawal.${right}Hint`));
        expect(text(html), lang).toContain(t("services.withdrawal.warn"));
        expect(/<blockquote lang="de" dir="ltr"[^>]*>(.*?)<\/blockquote>/.exec(html)?.[1], lang).toBe(EXCEPTION_LAW[right]);
      }
    }
  });
});

describe("a price", () => {
  it("is fixed or there is none; 0 is none", () => {
    expect(priceOf("fixed", "120,50")).toEqual({ priceMode: "fixed", priceCents: 12050 });
    expect(priceOf("fixed", "0")).toEqual({ priceMode: "free", priceCents: null });
    expect(priceOf("free", "120")).toEqual({ priceMode: "free", priceCents: null });
  });

  it("needs six digits of a telephone number in the legal notice, as the database counts them", () => {
    for (const phone of ["+49 30 1234567", "123456", "(030) 12-34"]) expect(hasPhone(phone), phone).toBe(true);
    for (const phone of ["", "  ", "12 34 5", "auf Anfrage", "\u0661\u0662\u0663\u0664\u0665\u0666", null, undefined]) expect(hasPhone(phone), String(phone)).toBe(false);
  });
});

describe("what a paid service still waits for", () => {
  const gate = (lang: Lang, reasons: GateReason[]) => draw(lang, <AcceptGroup state={{ settings: { ...defaultSettings(), enabled: true }, open: false, reasons, dpa: { accepted: AVV_NEWEST, newest: AVV_NEWEST, ok: true, graceUntil: null } } as unknown as BookingsState} calendars={null} />);
  const card = (html: string, reason: GateReason) => new RegExp(`data-gate-reason="${reason}".*?</li>`).exec(html)?.[0] ?? "";

  it("is on Optionen's list with the way to it, and a stop of the service with none", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const html = gate(lang, ["stopped", "phone", "payment"]);
      expect(text(card(html, "phone")), lang).toContain(t("gate.reasons.phone"));
      expect(card(html, "phone"), lang).toContain('href="/app/settings/legal"');
      expect(text(card(html, "payment")), lang).toContain(t("gate.paid.payment"));
      expect(card(html, "payment"), lang).toMatch(/<button/);
      expect(text(card(html, "stopped")), lang).toContain(t("options.reasons.stopped"));
      expect(card(html, "stopped"), lang).not.toMatch(/<(a|button)\b/);
    }
  });

  it("is a note beside the free ones, with the way to the legal notice or to the texts", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const phone = draw(lang, <PaidNote reason="phone" />);
      expect(text(phone), lang).toContain(t("gate.paid.phone"));
      expect(phone, lang).toContain('href="/app/settings/legal"');
      const payment = draw(lang, <PaidNote reason="payment" />);
      expect(text(payment), lang).toContain(t("gate.paid.payment"));
      expect(payment, lang).toContain('href="/app/bookings/options#texte"');
    }
  });
});

describe("the setup sheet's last button without the contract", () => {
  it("asks for it, or says what the card says about a version this build has no text for", () => {
    expect(dpaError(AVV_NEWEST)).toBe("setup.legal.errors.dpa");
    for (const newest of ["2027-06-01", null]) expect(dpaError(newest)).toBe("options.dpa.unavailable");
    expect(words("de")(dpaError("2027-06-01"))).toBe(de.app.bookings.options.dpa.unavailable);
  });
});

describe("what stays when a booking's details are deleted", () => {
  it("is a contract's proof and a withdrawal for 13 months, and a request without a contract for 30 days", () => {
    const at = "2027-05-01T08:00:00.000Z";
    const [months, days] = [String(BOOKING_LIMITS.purgeProofMonths), String(BOOKING_LIMITS.purgeClosedDays)];
    expect(proofWord({ contractAt: null, withdrawnAt: null })).toBe("proofRequest");
    expect(proofWord({ contractAt: at, withdrawnAt: null })).toBe("proof");
    expect(proofWord({ contractAt: at, withdrawnAt: at })).toBe("proof");
    expect(proofWord({ contractAt: null, withdrawnAt: at })).toBe("proofRevoked");
    for (const lang of LANGS) {
      const t = words(lang);
      expect(t("dialogs.forget.proof"), lang).toContain(months);
      expect(t("dialogs.forget.proofRequest"), lang).toContain(days);
      expect(t("dialogs.forget.proofRevoked"), lang).toMatch(new RegExp(`${months}.*${days}`));
    }
  });
});

describe("a declaration of withdrawal", () => {
  const sure: Withdrawal = {
    id: "w1", receivedAt: "2027-05-07T03:00:00.000Z", name: "Yusuf Kaya", contract: "LY-K7M2QX", email: "yusuf@example.com", reference: "LY-K7M2QX", bookingId: "b1", serviceTitle: "Beratung", startsAt: "2027-05-07T09:00:00.000Z",
    sure: true, outcome: "cancelled", right: "standard", refundBy: "2027-05-21", doneAt: null,
  };
  const unsure: Withdrawal = { ...sure, contract: "Termin am Montag\n<b>bald</b>", reference: null, bookingId: null, serviceTitle: null, startsAt: null, sure: false, outcome: "unmatched", right: null };
  const row = (lang: Lang, entry: Withdrawal) => draw(lang, <WithdrawalRow row={entry} busy={false} onMark={() => undefined} />);

  it("says what became of the appointment, with the last day to pay back only where money may go back", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const said = (entry: Withdrawal) => text(row(lang, entry));
      expect(said(sure), lang).toContain(t("withdrawals.cancelled", { date: "21. Mai" }));
      expect(said({ ...sure, outcome: "already" }), lang).toContain(t("withdrawals.already", { date: "21. Mai" }));
      expect(said({ ...sure, outcome: "recorded" }), lang).toContain(t("withdrawals.stays"));
      expect(said(unsure), lang).toContain(t("withdrawals.unsure"));
      for (const entry of [{ ...sure, outcome: "recorded" as const }, unsure]) expect(said(entry), lang).not.toContain("21. Mai");
    }
  });

  it("shows the appointment as the booking has it, or the person's own words as text, names and addresses isolated", () => {
    const matched = row("ar", sure);
    expect(text(matched)).toMatch(/Beratung · 7\. Mai um 11:00 · LY-K7M2QX/);
    expect(matched).toContain("<bdi>Yusuf Kaya</bdi>");
    expect(matched).toContain('<bdi dir="ltr">yusuf@example.com</bdi>');
    expect(row("ar", unsure)).toContain("Termin am Montag\n&lt;b&gt;bald&lt;/b&gt;");
  });

  it("leads to the booking only while there is one, and answers to the address alone", () => {
    expect(text(row("de", sure))).toContain(de.app.bookings.withdrawals.open);
    expect(text(row("de", { ...sure, bookingId: null }))).not.toContain(de.app.bookings.withdrawals.open);
    expect(row("de", sure)).toContain('href="mailto:yusuf@example.com"');
    expect(row("de", { ...sure, email: "a@example.com?bcc=b@example.com" })).toContain('href="mailto:a@example.com%3Fbcc%3Db%40example.com"');
  });
});

describe("a booking's facts", () => {
  const agreement: Agreement = {
    id: "a1", bookingId: "b1", reference: "LY-K7M2QX", username: "mila", serviceTitle: "Beratung", serviceDescription: null, place: "Studio", minutes: 60, priceCents: 9000, currency: "EUR", startsAt: "2027-05-20T08:00:00.000Z", withdrawal: "standard",
    trader: { name: "Mila Aurel", address: "Weg 1", phone: "+49 30 1234567", email: "mila@example.com" }, terms: { policy: "", paymentNote: "Bar", cancelUntilMinutes: 1440 }, noticeVersion: "2026-06-19",
    earlyText: "…", earlyAt: "2027-05-10T07:20:00.000Z", locale: "de", visitorName: "Lea Brandt", visitorEmail: "lea@example.com", agreedAt: "2027-05-10T07:20:00.000Z", contractAt: "2027-05-10T07:20:00.000Z",
    withdrawUntil: "2027-05-24T22:00:00.000Z", withdrawnAt: null,
  };
  const booking = (change: Partial<Agreement> | null): BookingDetail => ({
    id: "b1", reference: "LY-K7M2QX", status: "confirmed", source: "visitor", startsAt: "2027-05-20T08:00:00.000Z", endsAt: "2027-05-20T09:00:00.000Z", minutes: 60, serviceTitle: "Beratung", placeKind: "studio", placeLabel: "Studio",
    priceMode: "fixed", priceCents: 9000, currency: "EUR", visitorName: "Lea Brandt", visitorEmail: "lea@example.com", visitorPhone: null, flagged: false, expiresAt: null, createdAt: "2027-05-10T07:20:00.000Z", serviceId: "s1", optionId: "o1",
    placeDetail: null, visitorAddress: null, visitorNote: null, visitorTimeZone: null, visitorLocale: "de", cancelReason: null, sequence: 0, reschedules: 0, mailed: true, noShows: 0, events: [], mails: [],
    agreement: change === null ? null : { ...agreement, ...change },
  });
  const nothing = () => undefined;
  const drawn = (lang: Lang, change: Partial<Agreement> | null) => draw(lang, <DetailBody detail={booking(change)} fresh={false} lapsed={false} busy={null} onMove={nothing} onAccept={nothing} onDialog={nothing} onCalendar={nothing} onResend={nothing} />);

  it("say what the description said when it was booked, line by line, and nothing where it was empty", () => {
    for (const lang of LANGS) {
      const label = words(lang)("detail.agreed");
      const html = drawn(lang, { serviceDescription: "Schnitt und Farbe.\nMit Beratung." });
      expect(html, lang).toMatch(new RegExp(`data-agreed=""[^]*${label}[^]*<span dir="auto" class="whitespace-pre-line">Schnitt und Farbe.\nMit Beratung.</span>`));
      for (const change of [{ serviceDescription: null }, null]) expect(text(drawn(lang, change)), lang).not.toContain(label);
    }
  });

  it("name the last day of the period and the start that was asked for", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const said = text(drawn(lang, {}));
      // The moment kept is the midnight after it.
      expect(said, lang).toContain(`${t("detail.withdrawUntil")} 24. Mai`);
      expect(said, lang).toContain(t("detail.earlyValue", { time: "10. Mai, 9:20" }));
      expect(said, lang).not.toContain(t("detail.withdrawn"));
      expect(said, lang).not.toContain(t("detail.noRight"));
    }
  });

  it("say that there is no right to withdraw, name no period for a request, and nothing for a free booking", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const exception = text(drawn(lang, { withdrawal: "leisure", withdrawUntil: null, earlyAt: null, earlyText: null }));
      expect(exception, lang).toContain(t("detail.noRight"));
      expect(exception, lang).not.toContain(t("detail.withdrawUntil"));
      expect(text(drawn(lang, { contractAt: null, withdrawUntil: null })), lang).not.toContain(t("detail.withdrawUntil"));
      expect(drawn(lang, null), lang).not.toMatch(/data-(withdraw-until|early|no-right|withdrawn)/);
    }
  });

  it("say that a withdrawal arrived, and when", () => {
    for (const lang of LANGS) {
      const t = words(lang);
      const html = drawn(lang, { withdrawnAt: "2027-05-12T08:00:00.000Z" });
      expect(html, lang).toContain("data-withdrawn=");
      expect(text(html), lang).toContain(`${t("detail.withdrawnAt")} 12. Mai, 10:00`);
    }
  });
});
