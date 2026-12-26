import type { AvvVersion } from "./avv-versions";
import { list, p, type LegalBlock } from "./blocks";

// Relative imports only: next.config.ts loads this through live-guard.ts.

/** Stands above the part until bookings open (NEXT_PUBLIC_BOOKINGS). No part of a version. */
export const BOOKING_TERMS_NOT_OPEN = "Die Terminbuchung ist noch nicht freigeschaltet; dieser Teil gilt ab ihrem Start.";

/** One text per version. A version that was on the site is never changed (avv.test.ts holds its hash). */
const TEXTS: Readonly<Record<AvvVersion, readonly LegalBlock[]>> = {
  "2026-12-25": [
    p("Fassung 2026-12-25, dieselbe wie beim Vertrag zur Auftragsverarbeitung."),
    p(
      "Mit der Terminbuchung können Besucher Ihrer Seite Termine bei Ihnen buchen oder anfragen. " +
        "Wir stellen dafür die Technik: die Buchungsseite, die Verwaltung in Ihrem Konto und die E-Mails an Sie und Ihre Besucher. " +
        "E-Mails können ausbleiben; maßgeblich ist der Stand in Ihrem Konto. Unsere Haftung nach § 9 bleibt davon unberührt.",
    ),
    p(
      "Der Vertrag über den Termin und Ihre Leistung kommt nur zwischen Ihnen und dem Besucher zustande. " +
        "Wir sind daran nicht beteiligt und schulden weder den Termin noch die Leistung. Ihre Besucher bezahlen direkt bei Ihnen; wir nehmen dafür kein Geld entgegen.",
    ),
    p("Bezahlte Termine dürfen Sie nur als Unternehmer anbieten. Mit dem Einschalten eines Preises bestätigen Sie uns, dass Sie Unternehmer sind. Das zeigen wir Ihren Besuchern."),
    p("Gegenüber Ihren Besuchern sind Sie für Folgendes verantwortlich:"),
    list(
      "Impressum: Ihre Seite hat ein eigenes, richtiges Impressum. Ohne Namen, Anschrift und E-Mail-Adresse im Impressum nimmt Ihre Seite keine Buchungen an. " +
        "Diese drei Angaben prüfen wir nur auf Vollständigkeit. Je nach Beruf und Rechtsform brauchen Sie weitere, zum Beispiel Registernummer, " +
        "Umsatzsteuer-Identifikationsnummer, Kammer oder Aufsichtsbehörde (§ 5 DDG).",
      "Datenschutz: Für die Angaben Ihrer Besucher sind Sie der Verantwortliche im Sinne der DSGVO. Sie informieren Ihre Besucher darüber, was Sie mit den Angaben tun. " +
        "Das Buchungsformular zeigt dazu einen kurzen Hinweis in Ihrem Namen. " +
        "Nutzen Sie die Angaben für mehr, als dort steht, informieren Sie selbst darüber und setzen den Link zu Ihrer Datenschutzerklärung auf Ihre Seite. " +
        "Das gilt zum Beispiel, wenn Sie Ihre Buchungen in Google Kalender abonnieren, ein Postfach außerhalb der EU nutzen, " +
        "die Angaben länger aufbewahren oder für Werbung verwenden wollen. " +
        "Wählen Sie für die Angaben die kürzeste Frist, die Sie brauchen, und nennen Sie Ihren Besuchern auf Nachfrage den Grund dafür.",
      "Eigene Einträge: Tragen Sie Termine selbst ein, informieren Sie diese Personen selbst (Art. 13 und 14 DSGVO).",
      "Preise: Sie nennen richtige und vollständige Preise, gegenüber Verbrauchern Endpreise einschließlich Umsatzsteuer. " +
        "Steht der Preis vorher nicht fest, nehmen Sie nur Anfragen an und nennen den Preis, bevor Sie zusagen. " +
        "In Ihren Hinweisen zur Zahlung nennen Sie, wie Besucher bezahlen können, zum Beispiel bar oder mit Karte.",
      "Kostenlose Termine: Bei einem kostenlosen Termin dürfen Sie keine Gebühr verlangen, auch nicht für eine späte Absage oder wenn niemand kommt.",
      "Absage: Sie sagen vor der Buchung klar, bis wann Besucher absagen oder verschieben können und ob eine späte Absage etwas kostet. " +
        "Eine Gebühr für späte Absagen gilt gegenüber Verbrauchern nur, wenn sie vor der Buchung deutlich zu sehen ist, " +
        "nicht höher ist als der übliche Schaden und Sie ausdrücklich dazuschreiben: „Sie dürfen nachweisen, dass kein oder ein wesentlich geringerer Schaden entstanden ist.“",
      "Verbraucherrechte: Müssen Sie Ihren Besuchern vor dem Vertrag weitere Informationen geben, tun Sie das selbst. " +
        "Dazu gehört bei bezahlten Terminen zum Beispiel Ihre Telefonnummer.",
    ),
    p(
      "Die Buchungsseite hat noch kein Feld für eine Widerrufsbelehrung und keine Schaltfläche „Vertrag widerrufen“. " +
        "Für bezahlte Leistungen, die Verbraucher online buchen, gilt fast immer ein Widerrufsrecht von 14 Tagen. " +
        "Bezahlte Leistungen mit Widerrufsrecht dürfen Sie Verbrauchern deshalb zurzeit nicht über die Terminbuchung anbieten. " +
        "Kein Widerrufsrecht gibt es zum Beispiel bei Freizeitangeboten mit festem Termin und bei dringenden Reparaturen, um die der Kunde Sie ausdrücklich gebeten hat. " +
        "Dann müssen Sie Verbrauchern vor der Buchung sagen, dass sie nicht widerrufen können; schreiben Sie das in Ihre Bedingungen für Absagen. " +
        "Im Zweifel bieten Sie die Leistung nur kostenlos oder nur für Unternehmen an.",
    ),
    p(
      "Kann es sein, dass wir Ihre Einnahmen aus Terminen nach dem Plattformen-Steuertransparenzgesetz melden müssen, fragen wir Sie nach den Angaben, die das Gesetz verlangt, " +
        "zum Beispiel Ihre Steuer-Identifikationsnummer und Ihr Geburtsdatum. Bevor wir etwas melden, sagen wir es Ihnen. " +
        "Geben Sie die Angaben trotz zweier Erinnerungen nicht an, müssen wir die Terminbuchung für Sie sperren.",
    ),
    p(
      "Die Angaben Ihrer Besucher verarbeiten wir in Ihrem Auftrag. Dafür gilt der Vertrag zur Auftragsverarbeitung. " +
        "Er steht in voller Länge auf unserer Seite „Vertrag zur Auftragsverarbeitung“. " +
        "Diesen Vertrag und die Regeln zur Terminbuchung in diesen AGB nehmen Sie zusammen in Ihrem Konto an. " +
        "Ohne diese Annahme nimmt Ihre Seite keine Buchungen an, und Sie können keine Termine selbst eintragen und keinen Kalender verbinden.",
    ),
    p(
      "Zurzeit dürfen Sie die Terminbuchung nicht für Leistungen nutzen, bei denen Gesundheitsdaten anfallen, zum Beispiel ärztliche Leistungen, Therapie, " +
        "Physiotherapie oder Heilpraxis. Im Zweifel gilt: Lässt schon der Name der Leistung auf eine Krankheit, Verletzung oder Behandlung schließen, " +
        "dürfen Sie sie nicht anbieten. Wellness, Kosmetik, Sport und Beratung ohne solchen Bezug sind erlaubt. " +
        "Das Verbot gilt auch für Leistungen, bei denen schon die Buchung andere besonders geschützte Daten verrät (Art. 9 DSGVO), zum Beispiel zur Religion, " +
        "zur politischen Meinung oder zum Sexualleben. Fragen Sie Ihre Besucher nicht nach solchen Angaben, auch nicht im Feld für Nachrichten.",
    ),
    p(
      "Zurzeit dürfen Sie die Terminbuchung auch nicht nutzen, wenn Sie einer beruflichen Schweigepflicht nach § 203 StGB unterliegen, zum Beispiel als Rechtsanwältin, " +
        "Steuerberater, Wirtschaftsprüferin, Ärztin, Tierarzt, Apothekerin, Hebamme, Physiotherapeut, Psychotherapeutin, Berufspsychologe, " +
        "staatlich anerkannte Sozialarbeiterin oder als Mitarbeiter einer anerkannten Beratungsstelle.",
    ),
    p(
      "Verstoßen Sie gegen diese Regeln, bitten wir Sie zuerst, das zu ändern. " +
        "Reagieren Sie nicht innerhalb von 7 Tagen oder ist der Verstoß schwer, zum Beispiel weil Besucher gefährdet sind, " +
        "dürfen wir einzelne Leistungen oder die Terminbuchung vorübergehend abschalten. " +
        "Spätestens dann schreiben wir Ihnen per E-Mail, was passiert ist, ob uns jemand darauf hingewiesen hat, gegen welche Regel oder welches Gesetz es verstößt, " +
        "was wir abschalten, für wie lange und was Sie dagegen tun können. Ist der Verstoß behoben, schalten wir sofort wieder ein.",
    ),
    p(
      "Auf Dauer beenden wir die Terminbuchung für Sie nur, wenn ein Verstoß trotzdem nicht aufhört oder sich wiederholt, " +
        "wenn ein Gesetz oder eine Behörde es verlangt oder aus einem anderen wichtigen Grund. Den Grund nennen wir Ihnen mindestens 30 Tage vorher per E-Mail. " +
        "Schneller dürfen wir nur handeln, wenn Sie wiederholt verstoßen haben, ein Gesetz oder eine Behörde es verlangt oder ein zwingender Grund es erlaubt. " +
        "Dann nennen wir Ihnen den Grund unverzüglich.",
    ),
    p(
      "Künftige Termine sagen wir nur ab, wenn das zum Schutz der Besucher nötig ist. Sind Sie nicht einverstanden, schreiben Sie uns; wir prüfen es dann noch einmal. " +
        "Der Weg zu den Gerichten steht Ihnen immer offen. Über das Abschalten entscheidet ein Mensch, kein Programm.",
    ),
    p(
      "Wir ändern oder beenden die Terminbuchung nur aus einem triftigen Grund: ein neues Gesetz, die Sicherheit, der Ausfall oder Wechsel eines Dienstleisters, " +
        "eine Verbesserung, oder weil wir sie technisch oder wirtschaftlich nicht mehr weiterführen können. Eine Änderung kostet Sie nichts. " +
        "Wird die Terminbuchung für Sie dadurch schlechter oder endet sie, sagen wir es Ihnen mindestens 30 Tage vorher per E-Mail. " +
        "Sie können den Vertrag dann kostenlos beenden und Ihre Termine vorher exportieren. " +
        "Schneller geht es nur, wenn ein Gesetz oder eine Behörde es verlangt oder eine akute Gefahr besteht, zum Beispiel ein Angriff.",
    ),
    p(
      "Neue Regeln für die Terminbuchung gelten für Sie erst, wenn Sie ihnen in Ihrem Konto zustimmen. Erscheint eine neue Fassung, schreiben wir Ihnen eine E-Mail. " +
        "Stimmen Sie nicht zu, nimmt Ihre Seite 30 Tage nach dem Erscheinen keine neuen Buchungen mehr an.",
    ),
    p("Der Vertrag über die Terminbuchung läuft auf unbestimmte Zeit. Sie können ihn jederzeit ohne Frist beenden: Schalten Sie die Terminbuchung aus oder löschen Sie Ihr Konto."),
    p(
      "Sie sehen alle Angaben zu Ihren Buchungen und können sie jederzeit exportieren. Unser Team sieht sie gekürzt und nur aus bestimmten Gründen vollständig. " +
        "Unsere Dienstleister bekommen sie nur, soweit das für die Technik nötig ist. Näheres steht im Vertrag zur Auftragsverarbeitung. " +
        "Anderen geben wir sie nicht, und wir verkaufen sie nicht. Nach dem Löschen Ihres Kontos können Sie nicht mehr darauf zugreifen.",
    ),
    p("Ihre Texte, Bilder und Marken bleiben Ihre. Wir nutzen sie nur, um Ihre Seite und Ihre Termine zu zeigen und die E-Mails dazu zu senden."),
    p(
      "Löschen Sie Ihr Konto, löschen wir auch Ihre Buchungen. Steht ein Termin noch bevor, senden wir eine Absage, wenn wir zu diesem Termin schon eine E-Mail gesendet haben. " +
        "Allen anderen sagen Sie vorher selbst ab.",
    ),
  ],
  "2027-01-15": [
    p("Fassung 2027-01-15, dieselbe wie beim Vertrag zur Auftragsverarbeitung."),
    p(
      "Mit der Terminbuchung können Besucher Ihrer Seite Termine bei Ihnen buchen oder anfragen. " +
        "Wir stellen dafür die Technik: die Buchungsseite, die Verwaltung in Ihrem Konto und die E-Mails an Sie und Ihre Besucher. " +
        "E-Mails können ausbleiben; maßgeblich ist der Stand in Ihrem Konto. Unsere Haftung nach § 9 bleibt davon unberührt.",
    ),
    p(
      "Der Vertrag über den Termin und Ihre Leistung kommt nur zwischen Ihnen und dem Besucher zustande. " +
        "Wir sind daran nicht beteiligt und schulden weder den Termin noch die Leistung. Ihre Besucher bezahlen direkt bei Ihnen; wir nehmen dafür kein Geld entgegen.",
    ),
    p("Bezahlte Termine dürfen Sie nur als Unternehmer anbieten. Mit dem Einschalten eines Preises bestätigen Sie uns, dass Sie Unternehmer sind. Das zeigen wir Ihren Besuchern."),
    p("Gegenüber Ihren Besuchern sind Sie für Folgendes verantwortlich:"),
    list(
      "Impressum: Ihre Seite hat ein eigenes, richtiges Impressum. Ohne Namen, Anschrift und E-Mail-Adresse im Impressum nimmt Ihre Seite keine Buchungen an. " +
        "Für bezahlte Leistungen brauchen Sie dort auch eine Telefonnummer. Diese Angaben prüfen wir nur auf Vollständigkeit. " +
        "Je nach Beruf und Rechtsform brauchen Sie weitere, zum Beispiel Registernummer, " +
        "Umsatzsteuer-Identifikationsnummer, Kammer oder Aufsichtsbehörde (§ 5 DDG).",
      "Datenschutz: Für die Angaben Ihrer Besucher sind Sie der Verantwortliche im Sinne der DSGVO. Sie informieren Ihre Besucher darüber, was Sie mit den Angaben tun. " +
        "Das Buchungsformular zeigt dazu einen kurzen Hinweis in Ihrem Namen. " +
        "Nutzen Sie die Angaben für mehr, als dort steht, informieren Sie selbst darüber und setzen den Link zu Ihrer Datenschutzerklärung auf Ihre Seite. " +
        "Das gilt zum Beispiel, wenn Sie Ihre Buchungen in Google Kalender abonnieren, ein Postfach außerhalb der EU nutzen, " +
        "die Angaben länger aufbewahren oder für Werbung verwenden wollen. " +
        "Wählen Sie für die Angaben die kürzeste Frist, die Sie brauchen, und nennen Sie Ihren Besuchern auf Nachfrage den Grund dafür.",
      "Eigene Einträge: Tragen Sie Termine selbst ein, informieren Sie diese Personen selbst (Art. 13 und 14 DSGVO).",
      "Preise: Sie nennen richtige und vollständige Preise, gegenüber Verbrauchern Endpreise einschließlich Umsatzsteuer. " +
        "Online buchbar sind nur Leistungen mit festem Preis und kostenlose Leistungen. " +
        "Steht der Preis vorher nicht fest, vereinbaren Sie den Termin außerhalb der Buchungsseite. " +
        "Bei bezahlten Leistungen geben Sie auch an, wie man bei Ihnen bezahlen kann; fehlt das, sind sie nicht buchbar. " +
        "In Ihren Hinweisen zur Zahlung nennen Sie, wie Besucher bezahlen können, zum Beispiel bar oder mit Karte.",
      "Kostenlose Termine: Bei einem kostenlosen Termin dürfen Sie keine Gebühr verlangen, auch nicht für eine späte Absage oder wenn niemand kommt. " +
        "Die Angaben aus kostenlosen Buchungen nutzen Sie nur für den Termin selbst, nicht für Werbung oder andere Zwecke.",
      "Absage: Sie sagen vor der Buchung klar, bis wann Besucher absagen oder verschieben können und ob eine späte Absage etwas kostet. " +
        "Eine Gebühr für späte Absagen gilt gegenüber Verbrauchern nur, wenn sie vor der Buchung deutlich zu sehen ist, " +
        "nicht höher ist als der übliche Schaden und Sie ausdrücklich dazuschreiben: „Sie dürfen nachweisen, dass kein oder ein wesentlich geringerer Schaden entstanden ist.“ " +
        "Solange ein Verbraucher den Vertrag widerrufen kann, verlangen Sie für eine Absage keine Gebühr. Ihre Bedingungen dürfen sein Widerrufsrecht nicht einschränken.",
      "Verbraucherrechte: Bei bezahlten Leistungen zeigt die Buchungsseite vor der Buchung und in der Bestätigung Ihre Angaben aus dem Impressum " +
        "und, wo ein Widerrufsrecht gilt, die Widerrufsbelehrung und das Muster-Widerrufsformular. Prüfen Sie, ob das für Ihre Leistung stimmt und reicht. " +
        "Müssen Sie weitere Informationen geben, zum Beispiel zu Ihrer Berufshaftpflichtversicherung oder dazu, ob Sie an einer Verbraucherschlichtung teilnehmen, " +
        "schreiben Sie sie selbst in Ihr Impressum oder in Ihre Bedingungen.",
    ),
    p(
      "Für bezahlte Leistungen, die Verbraucher online buchen, gilt fast immer ein Widerrufsrecht von 14 Tagen. " +
        "Sie geben bei jeder bezahlten Leistung an, ob es gilt. Zwei Ausnahmen können Sie auswählen: Freizeitangebote mit festem Termin (§ 312g Abs. 2 Nr. 9 BGB) " +
        "und dringende Reparaturen bei einem Hausbesuch, um den der Verbraucher Sie ausdrücklich gebeten hat (§ 312g Abs. 2 Nr. 11 BGB). " +
        "Ob eine Ausnahme zutrifft, entscheiden und verantworten Sie. Im Zweifel lassen Sie das Widerrufsrecht gelten.",
    ),
    p(
      "Verbraucher können den Vertrag auf Linkyo über „Vertrag widerrufen“ widerrufen. " +
        "Diese Funktion stellen wir für Sie bereit, solange ein Widerruf möglich ist, auch wenn Sie keine Buchungen mehr annehmen. " +
        "Wir nehmen den Widerruf für Sie entgegen, bestätigen dem Verbraucher den Eingang und geben ihn sofort an Sie weiter: " +
        "in Ihrer Übersicht und in der Regel auch per E-Mail. " +
        "Passt er sicher zu einer Buchung (über den Link aus der E-Mail oder mit Buchungsnummer und E-Mail-Adresse der Buchung), ist die Frist nicht abgelaufen " +
        "und hat der Termin noch nicht begonnen, sagen wir den Termin für Sie ab. " +
        "Kamen an diesem Tag schon mehrere Versuche mit einer falschen Buchungsnummer oder E-Mail-Adresse, ordnen wir zum Schutz vor Missbrauch " +
        "einen Widerruf ohne diesen Link keiner Buchung zu: Dann geben wir ihn nur an Sie weiter, und den Termin sagen Sie selbst ab. " +
        "Ob der Widerruf wirksam ist, prüfen wir nicht.",
    ),
    p(
      "Sie prüfen jeden Widerruf und antworten dem Verbraucher. " +
        "Geld, das Sie schon bekommen haben, zahlen Sie unverzüglich zurück, spätestens 14 Tage nach dem Eingang, soweit der Widerruf wirksam ist. " +
        "Ein Widerruf gilt auch, wenn der Verbraucher Ihnen schreibt oder Sie anruft; den Termin sagen Sie dann selbst ab. " +
        "Für Termine, die Sie selbst eintragen, informieren Sie die Verbraucher selbst über Vertrag und Widerruf.",
    ),
    p(
      "Kann es sein, dass wir Ihre Einnahmen aus Terminen nach dem Plattformen-Steuertransparenzgesetz melden müssen, fragen wir Sie nach den Angaben, die das Gesetz verlangt, " +
        "zum Beispiel Ihre Steuer-Identifikationsnummer und Ihr Geburtsdatum. Bevor wir etwas melden, sagen wir es Ihnen. " +
        "Geben Sie die Angaben trotz zweier Erinnerungen nicht an, müssen wir die Terminbuchung für Sie sperren.",
    ),
    p(
      "Die Angaben Ihrer Besucher verarbeiten wir in Ihrem Auftrag. Dafür gilt der Vertrag zur Auftragsverarbeitung. " +
        "Er steht in voller Länge auf unserer Seite „Vertrag zur Auftragsverarbeitung“. " +
        "Diesen Vertrag und die Regeln zur Terminbuchung in diesen AGB nehmen Sie zusammen in Ihrem Konto an. " +
        "Ohne diese Annahme nimmt Ihre Seite keine Buchungen an, und Sie können keine Termine selbst eintragen und keinen Kalender verbinden.",
    ),
    p(
      "Zurzeit dürfen Sie die Terminbuchung nicht für Leistungen nutzen, bei denen Gesundheitsdaten anfallen, zum Beispiel ärztliche Leistungen, Therapie, " +
        "Physiotherapie oder Heilpraxis. Im Zweifel gilt: Lässt schon der Name der Leistung auf eine Krankheit, Verletzung oder Behandlung schließen, " +
        "dürfen Sie sie nicht anbieten. Wellness, Kosmetik, Sport und Beratung ohne solchen Bezug sind erlaubt. " +
        "Das Verbot gilt auch für Leistungen, bei denen schon die Buchung andere besonders geschützte Daten verrät (Art. 9 DSGVO), zum Beispiel zur Religion, " +
        "zur politischen Meinung oder zum Sexualleben. Fragen Sie Ihre Besucher nicht nach solchen Angaben, auch nicht im Feld für Nachrichten.",
    ),
    p(
      "Zurzeit dürfen Sie die Terminbuchung auch nicht nutzen, wenn Sie einer beruflichen Schweigepflicht nach § 203 StGB unterliegen, zum Beispiel als Rechtsanwältin, " +
        "Steuerberater, Wirtschaftsprüferin, Ärztin, Tierarzt, Apothekerin, Hebamme, Physiotherapeut, Psychotherapeutin, Berufspsychologe, " +
        "staatlich anerkannte Sozialarbeiterin oder als Mitarbeiter einer anerkannten Beratungsstelle.",
    ),
    p(
      "Verstoßen Sie gegen diese Regeln, bitten wir Sie zuerst, das zu ändern. " +
        "Reagieren Sie nicht innerhalb von 7 Tagen oder ist der Verstoß schwer, zum Beispiel weil Besucher gefährdet sind, " +
        "dürfen wir einzelne Leistungen oder die Terminbuchung vorübergehend abschalten. " +
        "Spätestens dann schreiben wir Ihnen per E-Mail, was passiert ist, ob uns jemand darauf hingewiesen hat, gegen welche Regel oder welches Gesetz es verstößt, " +
        "was wir abschalten, für wie lange und was Sie dagegen tun können. Ist der Verstoß behoben, schalten wir sofort wieder ein.",
    ),
    p(
      "Auf Dauer beenden wir die Terminbuchung für Sie nur, wenn ein Verstoß trotzdem nicht aufhört oder sich wiederholt, " +
        "wenn ein Gesetz oder eine Behörde es verlangt oder aus einem anderen wichtigen Grund. Den Grund nennen wir Ihnen mindestens 30 Tage vorher per E-Mail. " +
        "Schneller dürfen wir nur handeln, wenn Sie wiederholt verstoßen haben, ein Gesetz oder eine Behörde es verlangt oder ein zwingender Grund es erlaubt. " +
        "Dann nennen wir Ihnen den Grund unverzüglich.",
    ),
    p(
      "Künftige Termine sagen wir nur ab, wenn das zum Schutz der Besucher nötig ist. Sind Sie nicht einverstanden, schreiben Sie uns; wir prüfen es dann noch einmal. " +
        "Der Weg zu den Gerichten steht Ihnen immer offen. Über das Abschalten entscheidet ein Mensch, kein Programm.",
    ),
    p(
      "Wir ändern oder beenden die Terminbuchung nur aus einem triftigen Grund: ein neues Gesetz, die Sicherheit, der Ausfall oder Wechsel eines Dienstleisters, " +
        "eine Verbesserung, oder weil wir sie technisch oder wirtschaftlich nicht mehr weiterführen können. Eine Änderung kostet Sie nichts. " +
        "Wird die Terminbuchung für Sie dadurch schlechter oder endet sie, sagen wir es Ihnen mindestens 30 Tage vorher per E-Mail. " +
        "Sie können den Vertrag dann kostenlos beenden und Ihre Termine vorher exportieren. " +
        "Schneller geht es nur, wenn ein Gesetz oder eine Behörde es verlangt oder eine akute Gefahr besteht, zum Beispiel ein Angriff.",
    ),
    p(
      "Neue Regeln für die Terminbuchung gelten für Sie erst, wenn Sie ihnen in Ihrem Konto zustimmen. Erscheint eine neue Fassung, schreiben wir Ihnen eine E-Mail. " +
        "Stimmen Sie nicht zu, nimmt Ihre Seite 30 Tage nach dem Erscheinen keine neuen Buchungen mehr an.",
    ),
    p("Der Vertrag über die Terminbuchung läuft auf unbestimmte Zeit. Sie können ihn jederzeit ohne Frist beenden: Schalten Sie die Terminbuchung aus oder löschen Sie Ihr Konto."),
    p(
      "Sie sehen alle Angaben zu Ihren Buchungen und können sie jederzeit exportieren. Unser Team sieht sie gekürzt und nur aus bestimmten Gründen vollständig. " +
        "Unsere Dienstleister bekommen sie nur, soweit das für die Technik nötig ist. Näheres steht im Vertrag zur Auftragsverarbeitung. " +
        "Anderen geben wir sie nicht, und wir verkaufen sie nicht. Nach dem Löschen Ihres Kontos können Sie nicht mehr darauf zugreifen.",
    ),
    p("Ihre Texte, Bilder und Marken bleiben Ihre. Wir nutzen sie nur, um Ihre Seite und Ihre Termine zu zeigen und die E-Mails dazu zu senden."),
    p(
      "Löschen Sie Ihr Konto, löschen wir auch Ihre Buchungen. Steht ein Termin noch bevor, senden wir eine Absage, wenn wir zu diesem Termin schon eine E-Mail gesendet haben. " +
        "Allen anderen sagen Sie vorher selbst ab. " +
        "Nachweise über bezahlte Buchungen und Widerrufe bleiben bis zu 13 Monate, ohne Namen und E-Mail-Adresse Ihrer Besucher, aber mit Ihren Angaben aus dem Impressum. " +
        "So können wir einen späten Widerruf noch an Sie weitergeben.",
    ),
  ],
};

/**
 * The part "Terminbuchung" of the AGB (§ 3, #terminbuchung), one version of it: a creator accepts it together with the
 * contract for data processing of the same version (avv.ts, ADR 0142).
 */
export const bookingTerms = (version: AvvVersion): readonly LegalBlock[] => TEXTS[version];
