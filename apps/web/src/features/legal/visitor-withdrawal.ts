/** The texts of the law for the visitor of a paid appointment, filled in with the creator's Impressum. Not Linkyo's own (texts.ts). */
export const NOTICE_VERSION = "2026-06-19";
export type WithdrawalRight = "standard" | "leisure" | "urgent";
export interface Trader { name: string; address: string; phone: string; email: string }
export interface NoticeLine { kind: "title" | "heading" | "text" | "item"; text: string }
/** The Impressum's address on one line. */
export const oneLine = (value: string): string => value.split(/\s*\n\s*/).filter(Boolean).join(", ");
export const withdrawalNotice = (t: Trader, functionUrl: string): readonly NoticeLine[] => [
  { kind: "title", text: "Widerrufsbelehrung" },
  { kind: "heading", text: "Widerrufsrecht" },
  { kind: "text", text: "Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen." },
  { kind: "text", text: "Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag des Vertragsabschlusses." },
  { kind: "text", text: `Um Ihr Widerrufsrecht auszuüben, müssen Sie uns (${t.name}, ${oneLine(t.address)}, Telefon: ${t.phone}, E-Mail: ${t.email}) mittels einer eindeutigen Erklärung (z.B. ein mit der Post versandter Brief oder eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das beigefügte Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist. Sie können Ihr Widerrufsrecht auch online unter ${functionUrl} ausüben. Wenn Sie diese Online-Funktion nutzen, übermitteln wir Ihnen auf einem dauerhaften Datenträger (z. B. durch eine E-Mail) unverzüglich eine Eingangsbestätigung mit Informationen zum Inhalt der Widerrufserklärung sowie dem Datum und der Uhrzeit ihres Eingangs.` },
  { kind: "text", text: "Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden." },
  { kind: "heading", text: "Folgen des Widerrufs" },
  { kind: "text", text: "Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet." },
  { kind: "text", text: "Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen soll, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht." },
];
export const withdrawalForm = (t: Trader): readonly NoticeLine[] => [
  { kind: "title", text: "Muster-Widerrufsformular" },
  { kind: "text", text: "(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)" },
  { kind: "item", text: `An ${t.name}, ${oneLine(t.address)}, ${t.email}:` },
  { kind: "item", text: "Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung der folgenden Dienstleistung (*)" },
  { kind: "item", text: "Bestellt am (*)/erhalten am (*)" }, { kind: "item", text: "Name des/der Verbraucher(s)" }, { kind: "item", text: "Anschrift des/der Verbraucher(s)" },
  { kind: "item", text: "Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)" }, { kind: "item", text: "Datum" },
  { kind: "text", text: "(*) Unzutreffendes streichen." },
];
/** Beside the notice, never inside it (Art. 246a § 1 (3) no. 2 EGBGB). Own words. */
export const earlyEndHint = (name: string): string =>
  `Vorzeitiges Erlöschen des Widerrufsrechts: Ihr Widerrufsrecht erlischt, wenn ${name} die Dienstleistung vollständig erbracht hat und Sie vor Beginn ausdrücklich zugestimmt haben, dass vor Ablauf der Widerrufsfrist begonnen wird, und bestätigt haben, dass Sie den Verlust Ihres Widerrufsrechts kennen.`;
/** The words of § 312g (2) BGB under the creator's choice, German in every language. */
export const EXCEPTION_LAW: Readonly<Record<"leisure" | "urgent", string>> = {
  leisure: "§ 312g Abs. 2 Nr. 9 BGB: „Verträge zur Erbringung von Dienstleistungen in den Bereichen Beherbergung zu anderen Zwecken als zu Wohnzwecken, Beförderung von Waren, Kraftfahrzeugvermietung, Lieferung von Speisen und Getränken sowie zur Erbringung weiterer Dienstleistungen im Zusammenhang mit Freizeitbetätigungen, wenn der Vertrag für die Erbringung einen spezifischen Termin oder Zeitraum vorsieht“",
  urgent: "§ 312g Abs. 2 Nr. 11 BGB: „Verträge, bei denen der Verbraucher den Unternehmer ausdrücklich aufgefordert hat, ihn aufzusuchen, um dringende Reparatur- oder Instandhaltungsarbeiten vorzunehmen; dies gilt nicht hinsichtlich weiterer bei dem Besuch erbrachter Dienstleistungen, die der Verbraucher nicht ausdrücklich verlangt hat, oder hinsichtlich solcher bei dem Besuch gelieferter Waren, die bei der Instandhaltung oder Reparatur nicht unbedingt als Ersatzteile benötigt werden“",
};
