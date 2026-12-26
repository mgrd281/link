import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { COMPANY } from "./company";
import { earlyEndHint, EXCEPTION_LAW, NOTICE_VERSION, oneLine, withdrawalForm, withdrawalNotice, type Trader } from "./visitor-withdrawal";

/**
 * Anlage 1 zu Art. 246a § 1 Abs. 2 Satz 2 EGBGB (the notice) as the law has it since 19 June 2026, with its numbered slots.
 * [4] and [5] are for goods and stay out of a notice on a service.
 */
const NOTICE_VERBATIM = [
  "Widerrufsbelehrung",
  "Widerrufsrecht",
  "Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen.",
  "Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag [1].",
  "Um Ihr Widerrufsrecht auszuüben, müssen Sie uns ([2]) mittels einer eindeutigen Erklärung (z.B. ein mit der Post versandter Brief oder eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das beigefügte Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist. [3]",
  "Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden.",
  "Folgen des Widerrufs",
  "Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.",
  "[6]",
];
/** The notes on the slots, for a contract on services: what stands in each of them. */
const SLOTS = (trader: Trader, address: string, url: string): Readonly<Record<string, string>> => ({
  "[1]": "des Vertragsabschlusses",
  "[2]": `${trader.name}, ${address}, Telefon: ${trader.phone}, E-Mail: ${trader.email}`,
  "[3]": `Sie können Ihr Widerrufsrecht auch online unter ${url} ausüben. Wenn Sie diese Online-Funktion nutzen, übermitteln wir Ihnen auf einem dauerhaften Datenträger (z. B. durch eine E-Mail) unverzüglich eine Eingangsbestätigung mit Informationen zum Inhalt der Widerrufserklärung sowie dem Datum und der Uhrzeit ihres Eingangs.`,
  "[6]": "Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen soll, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht.",
});
/** Anlage 2 zu Art. 246a § 1 Abs. 2 Satz 1 Nr. 1 EGBGB (the form), with its slot. */
const FORM_VERBATIM = [
  "Muster-Widerrufsformular",
  "(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)",
  "An [hier ist der Name, die Anschrift und die E-Mail-Adresse des Unternehmers durch den Unternehmer einzufügen]:",
  "Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung der folgenden Dienstleistung (*)",
  "Bestellt am (*)/erhalten am (*)",
  "Name des/der Verbraucher(s)",
  "Anschrift des/der Verbraucher(s)",
  "Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)",
  "Datum",
  "(*) Unzutreffendes streichen.",
];

const TRADER: Trader = { name: "Lea Sommer", address: "Musterstraße 1\n10115 Berlin", phone: "030 1234567", email: "hallo@example.org" };
const URL = "https://linkyo.app/de/termin?widerruf=lea";
const CREATE = "create or replace function public.booking_create(";
const MIGRATIONS = path.join(import.meta.dirname, "../../../../../supabase/migrations");

describe("the law's texts for the visitor of a paid appointment", () => {
  it("names the version that the database writes into every agreement", () => {
    const newest = readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(path.join(MIGRATIONS, name), "utf8"))
      .findLast((sql) => sql.includes(CREATE));
    const body = newest?.slice(newest.indexOf(CREATE)) ?? "";
    expect(/case when chosen ->> 'withdrawal' = 'standard' then '(\d{4}-\d{2}-\d{2})' end/.exec(body)?.[1]).toBe(NOTICE_VERSION);
  });

  it("is the law's notice, word for word, with the creator's contact data and the address of the function in its slots", () => {
    const slots = SLOTS(TRADER, "Musterstraße 1, 10115 Berlin", URL);
    const filled = NOTICE_VERBATIM.map((line) => line.replace(/\[\d\]/g, (slot) => slots[slot] ?? slot));
    expect(filled.join("\n")).not.toMatch(/\[\d\]/);
    const notice = withdrawalNotice(TRADER, URL);
    expect(notice.map((line) => line.text)).toEqual(filled);
    expect(notice.map((line) => line.kind)).toEqual(["title", "heading", "text", "text", "text", "text", "heading", "text", "text"]);
  });

  it("is the law's form, word for word, addressed to the creator", () => {
    const form = withdrawalForm(TRADER);
    expect(form.map((line) => line.text)).toEqual(FORM_VERBATIM.map((line) => line.replace(/\[.*\]/, "Lea Sommer, Musterstraße 1, 10115 Berlin, hallo@example.org")));
    expect(form.map((line) => line.kind)).toEqual(["title", "text", ...Array.from({ length: 7 }, () => "item"), "text"]);
  });

  it("names the creator and never Linkyo, and leaves no slot open", () => {
    const texts = [...withdrawalNotice(TRADER, URL), ...withdrawalForm(TRADER)].map((line) => line.text).concat(earlyEndHint(TRADER.name), Object.values(EXCEPTION_LAW));
    expect(earlyEndHint(TRADER.name)).toContain("wenn Lea Sommer die Dienstleistung vollständig erbracht hat");
    for (const text of texts) {
      expect(text).not.toMatch(/undefined|[[\]{}]| {2}/);
      expect(text.replaceAll(URL, "")).not.toMatch(/linkyo/i);
      for (const value of Object.values(COMPANY)) expect(text).not.toContain(value);
    }
  });

  it("puts an address of several lines on one", () => {
    expect(oneLine("Musterstraße 1 \n\n 10115 Berlin\n")).toBe("Musterstraße 1, 10115 Berlin");
    expect(oneLine("Musterstraße 1, 10115 Berlin")).toBe("Musterstraße 1, 10115 Berlin");
  });
});
