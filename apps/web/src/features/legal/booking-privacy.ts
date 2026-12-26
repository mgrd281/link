import { h2, h3, list, p, type LegalBlock } from "./blocks";
import { COMPANY } from "./company";

// Relative imports only: next.config.ts loads this through live-guard.ts.

/** The first sentence of the section until bookings open (NEXT_PUBLIC_BOOKINGS). */
const NOT_OPEN = "Die Terminbuchung ist noch nicht freigeschaltet; dieser Abschnitt gilt ab ihrem Start.";

/**
 * The Datenschutz on bookings (#terminbuchung; ADR 0110, 0142): what is stored about a visitor and a creator, why, for how
 * long and who gets it. `open`: bookings are on in this build. It decides about the first sentence and nothing else.
 *
 * Facts to keep in step with the code: the newest `booking_purge`, `booking_forget` and `booking_link_resend` in
 * supabase/migrations (periods, what stays), `booking_withdraw` and `booking_profile_deleted` there (the proofs of paid
 * bookings and withdrawals, what stays of them without an account), features/bookings/limits.ts (the limits), features/bookings/server/tokens.ts and
 * receipt.ts (check values, the receipt), features/bookings/server/invite.ts and feed.ts (calendar files), and
 * features/bookings/server/calendars.ts (connected calendars). It is one text with /avv, the contract with the creator: a
 * change here asks whether the contract still says the same.
 */
export function bookingPrivacy(open: boolean): LegalBlock[] {
  return [
    h2("Terminbuchung auf Creator-Seiten", "terminbuchung"),
    ...(open ? [] : [p(NOT_OPEN)]),
    p(
      "Creator können auf ihrer Seite Termine anbieten. Als Besucher buchen Sie dort ohne Konto bei Linkyo. " +
        "Dieser Abschnitt sagt, welche Angaben dabei verarbeitet werden, wer dafür verantwortlich ist und wie lange sie bleiben.",
    ),
    h3("Wer verantwortlich ist"),
    p(
      "Den Termin vereinbaren Sie mit dem Creator, nicht mit Linkyo. Für Ihre Angaben zum Termin ist deshalb der Creator verantwortlich. " +
        "Seinen Namen, seine Anschrift und seine E-Mail-Adresse nennt das Buchungsformular. " +
        "Wir speichern und versenden Ihre Angaben in seinem Auftrag (Auftragsverarbeitung, Art. 28 DSGVO).",
    ),
    p("Selbst verantwortlich sind wir für:"),
    list(
      "den Schutz der Buchungsseiten vor Missbrauch;",
      "das Ausliefern der Seiten (siehe „Hosting“);",
      "Eingriffe unseres Teams bei Missbrauch oder aus rechtlichen Gründen und das Protokoll darüber, was unser Team mit Buchungen getan hat;",
      "Meldungen rechtswidriger Inhalte;",
      "Nachweise über kostenpflichtige Buchungen und Widerrufe, nachdem der Creator sein Konto gelöscht hat, und Widerrufe, die wir keinem Creator zuordnen können;",
      "Zählungen ohne Personenbezug, mit denen wir den Betrieb überwachen, zum Beispiel wie viele Termine gebucht oder abgesagt wurden.",
    ),
    p(
      "Rechtsgrundlage dafür ist unser berechtigtes Interesse an sicheren und zuverlässigen Buchungsseiten und daran, einen Widerruf noch weiterzugeben (Art. 6 Abs. 1 lit. f DSGVO). " +
        "Wo ein Gesetz uns verpflichtet, zum Beispiel bei Meldungen rechtswidriger Inhalte, ist es diese Pflicht (Art. 6 Abs. 1 lit. c DSGVO in Verbindung mit Art. 16 und 17 der " +
        "Verordnung (EU) 2022/2065).",
    ),
    p(
      "Wenden Sie sich wegen des Schutzes vor Missbrauch an uns. Wir informieren Sie darüber und erfüllen Ihre Rechte, " +
        "auch wenn eine Behörde uns und den Creator dafür gemeinsam verantwortlich sieht.",
    ),
    h3("Welche Angaben gespeichert werden"),
    p("Wenn Sie einen Termin buchen oder anfragen, speichern wir:"),
    list(
      "Ihren Namen und Ihre E-Mail-Adresse; ohne diese beiden Angaben ist keine Buchung möglich;",
      "Ihre Telefonnummer, nur wenn der Creator danach fragt;",
      "Ihre Adresse, nur wenn der Creator zu Ihnen kommt;",
      "Ihre Nachricht an den Creator, nur wenn er dieses Feld anbietet und Sie etwas hineinschreiben;",
      "die Sprache der Seite und die Zeitzone Ihres Browsers;",
      "den Termin: Leistung, Dauer, Preis, Ort, Beginn, Ende, Buchungsnummer und Stand, zum Beispiel bestätigt, abgesagt oder nicht erschienen;",
      "bei kostenpflichtigen Terminen einen Nachweis: was vereinbart war, die Angaben des Creators, Ihre Erklärung zum Beginn vor Ablauf der Widerrufsfrist mit Zeitpunkt " +
        "und, wenn Sie widerrufen, Ihren Widerruf mit Name, E-Mail-Adresse, Angaben zum Vertrag und Zeitpunkt;",
      "den Grund einer Absage, wenn Sie einen nennen;",
      "den Verlauf: wann der Termin zum Beispiel gebucht, angenommen, verschoben oder abgesagt wurde und wann Angaben gelöscht wurden, und ob Sie, der Creator, " +
        "unser Team oder das System das getan hat;",
      "Prüfwerte Ihrer E-Mail-Adresse und Ihrer Angaben (siehe „Prüfwerte bei der Buchung“);",
      "zu jeder E-Mail ihre Art, den Zeitpunkt, ob sie zugestellt wurde, und ihre Nummer beim E-Mail-Dienstleister. " +
        "Ihren Inhalt bewahren wir nur auf, bis sie gesendet ist oder nicht mehr gesendet wird.",
    ),
    p("Steht bei Telefonnummer oder Adresse nicht „optional“, ist auch ohne sie keine Buchung möglich."),
    p(
      "Der Creator kann einen Termin auch selbst für Sie eintragen, zum Beispiel nach einem Anruf. Dann haben wir Ihre Angaben von ihm und speichern, was er einträgt: " +
        "Ihren Namen und, wenn er sie angibt, E-Mail-Adresse, Telefonnummer, Adresse und eine Notiz. Dieser Abschnitt gilt dann genauso.",
    ),
    p("Bitte schreiben Sie keine Angaben zu Ihrer Gesundheit in die Nachricht. Zahlungsdaten fragen wir nicht ab: Sie bezahlen direkt beim Creator."),
    h3("Wozu und auf welcher Grundlage"),
    p(
      "Der Creator nutzt Ihre Angaben, um den Termin mit Ihnen zu vereinbaren und durchzuführen (Art. 6 Abs. 1 lit. b DSGVO). " +
        "In seinem Auftrag senden wir Ihnen dazu E-Mails: den Eingang einer Anfrage und die Antwort darauf, einen Code zur Bestätigung, die Bestätigung, Änderungen, " +
        "eine Absage, die Eingangsbestätigung eines Widerrufs und auf Ihren Wunsch die Links zu Ihren Terminen.",
    ),
    p(
      "Erinnerungen senden wir nur, wenn wir sie freigeschaltet haben und der Creator sie eingestellt hat; voreingestellt ist eine am Tag vorher, " +
        "mehr als zwei je Termin gibt es nicht (wird der Termin verschoben, zählen sie neu). Sie sind für den Termin nicht nötig. " +
        "Grundlage ist das berechtigte Interesse des Creators, dass Termine nicht vergessen werden (Art. 6 Abs. 1 lit. f DSGVO). Sie können Erinnerungen jederzeit widersprechen.",
    ),
    p("Alle diese E-Mails enthalten keine Werbung und kein Tracking."),
    p(
      "Nach dem Termin bewahrt der Creator Ihre Angaben für die Frist auf, die unter „Wie lange Ihre Angaben bleiben“ steht, um Rückfragen zu klären, und sieht, " +
        "wie oft Sie zu Terminen bei ihm nicht erschienen sind. Grundlage ist sein berechtigtes Interesse an verlässlichen Terminen (Art. 6 Abs. 1 lit. f DSGVO). " +
        "Vermerkt er, dass Sie nicht erschienen sind, senden wir Ihnen dazu keine E-Mail; Sie sehen es über den Link zu Ihrem Termin.",
    ),
    p(
      "Den Nachweis über eine kostenpflichtige Buchung und einen Widerruf bewahrt der Creator durch uns auf, um seine gesetzlichen Pflichten zu erfüllen " +
        "und damit beide Seiten ihre Rechte belegen können (Art. 6 Abs. 1 lit. c und f DSGVO). " +
        "Hat er sein Konto gelöscht, bewahren wir ihn ohne Ihren Namen und Ihre E-Mail-Adresse in eigener Verantwortung auf, um einen Widerruf noch weiterzugeben " +
        "(Art. 6 Abs. 1 lit. f DSGVO). " +
        "Nennt ein Widerruf keinen Creator, den wir erkennen, lesen wir ihn selbst, um ihn weiterzugeben (Art. 6 Abs. 1 lit. f DSGVO).",
    ),
    h3("Schutz vor Missbrauch"),
    p(
      "Vor Missbrauch schützen wir die Buchungsseiten in eigener Verantwortung. " +
        "Dafür berechnet unser Server Prüfwerte (HMAC-SHA-256) aus Ihrer IP-Adresse und aus Ihrer E-Mail-Adresse. " +
        "Mit ihnen zählen wir, wie oft jemand bucht, einen Link anfordert, einen falschen Code oder einen falschen Link nutzt und wie viele E-Mails wir an eine Adresse senden. " +
        "Ist eine Grenze erreicht, verlangen wir einen Code aus einer E-Mail oder lehnen die Anfrage ab. " +
        "Ist die Grenze für E-Mails an eine Adresse an einem Tag erreicht, nehmen wir mit dieser Adresse an diesem Tag keine neue Buchung an. " +
        "Über eine Änderung oder Absage durch den Creator oder unser Team senden wir dann in der Regel keine E-Mail. " +
        "Über Ihre eigenen Änderungen und Absagen und die Erinnerungen senden wir weiter. " +
        "Widerrufe zählen wir nur, wenn sie zu keiner Buchung sicher passen. Ist dabei eine Grenze erreicht, nennt die Seite den direkten Weg zum Creator, " +
        "oder wir geben den Widerruf weiter, ohne ihn einer Buchung zuzuordnen.",
    ),
    p(
      "Einen Code verlangen wir auch, wenn das Formular ungewöhnlich schnell oder erst nach mehr als einem Tag abgeschickt wird. " +
        "Ein für Menschen unsichtbares Feld erkennt Programme; ist es ausgefüllt, lehnen wir die Buchung ab.",
    ),
    p(
      "Der Prüfwert der IP-Adresse ist jeden Tag ein anderer. Er steht bis zum Löschen des Zählers zusammen mit der Buchung, die Sie gemacht haben. " +
        "Die IP-Adresse selbst speichern wir nicht zur Buchung. Wir gleichen sie mit einer Liste gesperrter Adressen ab und zählen kurz im Arbeitsspeicher des Servers, " +
        "wie viele Anfragen von einem Anschluss kommen. Auf der Liste stehen IP-Adressen, von denen Missbrauch ausging, mit Grund und Datum. " +
        "Sie bleiben dort 6 Monate, nachdem wir sie zuletzt gesperrt haben, wenn unser Team sie nicht früher entfernt. " +
        "Im Protokoll unseres Teams bleibt vermerkt, welche Adresse wir gesperrt haben.",
    ),
    h3("Prüfwerte bei der Buchung"),
    p("Drei Prüfwerte stehen bei der Buchung selbst, solange dort Ihre Angaben stehen:"),
    list(
      "Ein Prüfwert Ihrer E-Mail-Adresse gilt nur für diesen Creator. " +
        "Er zeigt ihm, wie oft Sie zu früheren Terminen bei ihm nicht erschienen sind, und findet Ihre Termine bei ihm wieder, wenn Sie Ihren Link noch einmal anfordern. " +
        "Mit ihm begrenzen wir auch, wie viele offene Termine eine Adresse bei diesem Creator ohne Code haben kann, und der Creator kann damit Ihre Angaben aus allen vergangenen, " +
        "abgesagten und abgelehnten Terminen auf einmal löschen.",
      "Ein zweiter Prüfwert Ihrer E-Mail-Adresse gilt für ganz Linkyo. Mit ihm zählen wir, wie viele Buchungs-E-Mails an Ihre Adresse gehen, damit niemand Ihr Postfach füllt.",
      "Ein Prüfwert über alle Angaben Ihrer Buchung (SHA-256) verhindert, dass dieselbe Buchung zweimal gespeichert wird.",
    ),
    h3("Wer Ihre Angaben bekommt"),
    list(
      "Der Creator. Er sieht alle Angaben zu Ihrer Buchung in seinem Konto und bekommt sie per E-Mail. " +
        "Er kann sie als Datei exportieren und in seinen eigenen Kalender übernehmen. " +
        "An E-Mails über neue, geänderte und abgesagte Termine hängt eine Kalenderdatei mit Leistung, Zeit, Ort und Ihrem vollständigen Namen, " +
        "bei einem Hausbesuch auch mit Ihrer Adresse. Sein E-Mail- oder Kalenderanbieter kann sie übernehmen.",
      "Der Kalenderanbieter des Creators, wenn der Creator seine Buchungen dort abonniert. " +
        "Er bekommt Beginn, Ende und Stand des Termins, die Leistung und Ihren Vornamen nur, wenn der Creator das einschaltet.",
      "Unsere Dienstleister: Vercel Inc., USA (Server und Auslieferung der Seiten), Supabase Pte. Ltd., Singapur (Datenbank) und Scaleway S.A.S., " +
        "Frankreich (Versand der E-Mails).",
      "Unser Team. Ihren Namen und Ihre E-Mail-Adresse zeigt ihm der Teambereich nur gekürzt. Leistung, Ort, Zeit, Stand und Verlauf sieht dort, wer Buchungen einsehen darf. " +
        "Vollständig, mit der Telefonnummer, öffnen Name und E-Mail-Adresse nur dazu Berechtigte, mit einem zweiten Anmeldeschritt und einem dieser Gründe: " +
        "Sie bitten darum, der Creator bittet darum, Missbrauch oder ein rechtlicher Grund. Ihre Adresse und Ihre Nachricht zeigt der Teambereich nie. " +
        "Wir protokollieren, wann unser Team nach einer E-Mail-Adresse gesucht, Kontaktdaten geöffnet oder in eine Buchung eingegriffen hat. " +
        "Diese Einträge löschen wir nach 12 Monaten.",
    ),
    p(
      "Auch Ihr eigener E-Mail-Anbieter bekommt, was in unseren E-Mails steht. " +
        "An der Bestätigung, an einer Änderung und an einer Absage hängt eine Kalenderdatei mit Titel, Zeit, Ort, Ihrem Namen, Ihrer E-Mail-Adresse, " +
        "der Buchungsnummer und dem Link zu Ihrem Termin (in der Absage ohne Link). Manche E-Mail-Anbieter lesen sie von selbst und tragen den Termin in Ihren Kalender ein.",
    ),
    p(
      "In der Bestätigung und bei einer Änderung stehen außerdem Links, mit denen Sie den Termin bei Google, Outlook.com oder Microsoft 365 eintragen können. " +
        "Erst wenn Sie einen dieser Links öffnen, bekommt dieser Anbieter Titel, Zeit und Ort des Termins, bei einem Hausbesuch also auch Ihre Adresse.",
    ),
    h3("Länder außerhalb der EU"),
    p(
      "Die Datenbank und die Server-Funktionen laufen in der Region Frankfurt am Main. Ausgeliefert werden die Seiten über das weltweite Netz von Vercel; " +
        "Ihre Anfrage läuft dabei über einen Standort in Ihrer Nähe. " +
        "Protokolle und Betriebsdaten können Vercel und Supabase auch in anderen Ländern verarbeiten, vor allem in den USA. " +
        "Vercel Inc. und Supabase Pte. Ltd. haben ihren Sitz außerhalb der EU.",
    ),
    p("Gelangen Daten dabei in ein Land außerhalb der EU, ist die Grundlage dafür:"),
    list(
      "bei Vercel der Angemessenheitsbeschluss der EU-Kommission zum EU-US Data Privacy Framework (Art. 45 DSGVO), nach dem Vercel Inc. zertifiziert ist, " +
        "dazu die Standardvertragsklauseln der EU-Kommission (Art. 46 Abs. 2 lit. c DSGVO);",
      "bei Supabase die Standardvertragsklauseln der EU-Kommission (Art. 46 Abs. 2 lit. c DSGVO), weil es für Singapur keinen Angemessenheitsbeschluss gibt.",
    ),
    p(
      `Eine Kopie der Standardvertragsklauseln senden wir Ihnen auf Anfrage. Schreiben Sie an ${COMPANY.email}. ` +
        "Welchen Anbieter der Creator für seine E-Mails und seinen Kalender nutzt, entscheidet er selbst.",
    ),
    h3("Wie lange Ihre Angaben bleiben"),
    list(
      "Nach einem Termin: 30, 90 oder 365 Tage. Die Frist wählt der Creator, voreingestellt sind 90 Tage; das Buchungsformular nennt sie. " +
        "Es gilt die Frist, die bei Ihrer Buchung eingestellt war. Verkürzt der Creator sie danach, gilt das auch für frühere Termine. " +
        "Verlängert er sie, gilt das nur für neue Buchungen.",
      "Nach einer Absage: 30 Tage. Liegt der abgesagte Termin dann noch in der Zukunft, bleibt bis dahin ein Eintrag ohne Ihre Angaben.",
      "Eine Anfrage, die der Creator ablehnt oder nicht rechtzeitig beantwortet: 30 Tage.",
      "Eine Reservierung, die Sie nicht mit dem Code bestätigen: ein Tag, nachdem sie verfallen ist.",
      "Eine Reservierung, die Sie bestätigen, die aber nicht mehr zustande kommt, weil dem Creator zu wenig Zeit für eine Antwort bleibt: 30 Tage.",
      "Nachweis über eine kostenpflichtige Buchung: 13 Monate nach Vertragsschluss, bei einer Anfrage ohne Zusage 30 Tage. Widerruf: 13 Monate nach Eingang.",
      "Die Zähler gegen Missbrauch: 24 Stunden.",
      "Nachweise über E-Mails, die zu keiner Buchung mehr gehören, zum Beispiel wenn Sie Ihren Link anfordern: 7 Tage, ohne Inhalt, aber mit einem Prüfwert Ihrer E-Mail-Adresse.",
      "Beim E-Mail-Dienstleister Scaleway: Der Inhalt einer E-Mail wird gelöscht, sobald sie zugestellt oder endgültig gescheitert ist, normalerweise nach höchstens 36 Stunden, " +
        "in Sonderfällen nach bis zu 15 Tagen; verschlüsselte Sicherungskopien bleiben 7 Tage. " +
        "Ihre E-Mail-Adresse, den Betreff (oft mit Leistung und Datum) und die Zeiten der Zustellung bewahrt Scaleway auf, solange wir unsere Absender-Domain dort nutzen. " +
        "Auf Ihre Anfrage lassen wir sie früher löschen.",
    ),
    p("In unserer Datenbank löschen wir einmal in jeder Nacht. Deshalb kann es bis zu einen Tag länger dauern."),
    p(
      "Von einem vergangenen Termin bleibt danach ein Eintrag ohne Ihre Angaben: Leistung, Dauer, Preis, Ort, Zeit, Stand, Sprache, Verlauf und Buchungsnummer. " +
        "Er bleibt, bis der Creator sein Konto löscht.",
    ),
    p(
      "Löscht der Creator sein Konto, löschen wir seine Buchungen sofort; vom Nachweis bleibt bis zu seiner Frist nur der Teil ohne Ihren Namen und Ihre E-Mail-Adresse. " +
        "Steht Ihr Termin noch bevor, senden wir eine Absage, wenn wir zu diesem Termin schon eine E-Mail gesendet haben. " +
        "Die Angaben dafür bleiben, bis diese E-Mail gesendet ist, längstens bis zum Ende des Termins.",
    ),
    p(
      "Was der Creator außerhalb von Linkyo aufbewahrt, zum Beispiel in seinem Postfach, in seinem Kalender oder in einer exportierten Datei, löschen wir nicht. " +
        "Dafür ist er selbst verantwortlich.",
    ),
    h3("Ihre Rechte bei der Terminbuchung"),
    p(
      "Für Ihre Angaben zum Termin wenden Sie sich bitte an den Creator. " +
        "Bei ihm können Sie Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit verlangen (Art. 15 bis 18 und 20 DSGVO). " +
        "Schreiben Sie uns, geben wir Ihre Anfrage an ihn weiter.",
    ),
    p(
      "Vieles geht auch ohne Anfrage. Über den Link in Ihrer E-Mail sehen Sie Ihren Termin (Stand, Leistung, Zeit, " +
        "Ort und Buchungsnummer) und können ihn verschieben oder absagen, solange und so oft der Creator es erlaubt. Der Link öffnet sich bis 30 Tage nach dem Termin. " +
        "Widerrufen können Sie auch danach und ohne Link, über „Vertrag widerrufen“ auf der Buchungsseite. " +
        "Eine falsche E-Mail-Adresse können Sie einmal korrigieren, innerhalb von 15 Minuten nach der Buchung.",
    ),
    p(
      "Ist der Termin vorbei, abgesagt oder abgelehnt, können Sie dort „Meine Angaben löschen“ wählen. Das gilt für diesen Termin in unserer Datenbank. " +
        "Damit löschen wir auch unsere Nachweise über die E-Mails dazu. " +
        "Nachweise über kostenpflichtige Buchungen und Widerrufe bleiben bis zu ihrer Frist (Art. 17 Abs. 3 lit. e DSGVO). " +
        "Die Zähler dieses Tages zählen ohne Bezug zur Buchung weiter, bis sie in der Nacht nach diesem Tag gelöscht werden.",
    ),
    p(
      "Sie können sich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO). " +
        "Für uns zuständig ist der Hamburgische Beauftragte für Datenschutz und Informationsfreiheit, Ludwig-Erhard-Str. 22, 20459 Hamburg, datenschutz-hamburg.de. " +
        "Für den Creator kann eine andere Behörde zuständig sein.",
    ),
    h3("Ihr Widerspruchsrecht"),
    p("Aus Gründen, die sich aus Ihrer besonderen Situation ergeben, können Sie jederzeit widersprechen (Art. 21 DSGVO):"),
    list(
      "beim Creator, wenn er Ihre Angaben nach dem Termin aufbewahrt, sieht, wie oft Sie nicht erschienen sind, oder Sie an Termine erinnern lässt;",
      "bei uns, wenn wir Angaben zum Schutz vor Missbrauch, im Protokoll unseres Teams, als Nachweis nach dem Löschen eines Creator-Kontos " +
        `oder aus einem Widerruf verarbeiten, den wir keinem Creator zuordnen können. Schreiben Sie an ${COMPANY.email}. ` +
        "Wir hören dann auf, wenn wir keine zwingenden Gründe haben.",
    ),
    p("Auch Ihre anderen Rechte aus „Ihre Rechte“ haben Sie für das, was wir selbst verantworten, uns gegenüber."),
    h3("Keine Cookies"),
    p(
      "Beim Buchen setzen wir keine Cookies, speichern nichts auf Ihrem Gerät und laden nichts von Dritten. " +
        "Die Zeitzone Ihres Browsers lesen wir für die Uhrzeiten Ihres Termins. " +
        "Die Seite „Dein Termin“, auf der Sie ihn verwalten, liest außerdem, ob Sie auf Linkyo schon eine Darstellung gewählt haben (hell oder dunkel); sie speichert dabei " +
        "nichts. Beides brauchen wir, um Ihnen die Seite mit den richtigen Uhrzeiten und in Ihrer Darstellung zu zeigen (§ 25 Abs. 2 Nr. 2 TDDDG).",
    ),
    p(
      "Direkt nach der Buchung steht eine Quittung in der Adresse der Seite. " +
        "Mit ihr zeigt die Seite eine Stunde lang Ihren Termin und Ihre gekürzte E-Mail-Adresse (zwei Minuten lang die vollständige). Ändern lässt sich damit nichts. " +
        "Geben Sie diese Adresse in dieser Zeit nicht weiter.",
    ),
    h3("Wenn Sie selbst Termine anbieten"),
    p(
      "Bieten Sie als Creator Termine an, speichern wir Ihre Einstellungen dafür: " +
        "Leistungen, Orte, Preise, Zeiten, Abwesenheiten mit Ihrer Bezeichnung, das Bundesland für Feiertage, Bedingungen, Hinweise zur Zahlung, Ihren Video-Link, " +
        "einen Prüfwert der Adresse Ihres Kalender-Abos und die E-Mail-Adresse für Benachrichtigungen. " +
        "Dazu kommen Ihre Antwort auf die Frage nach Gesundheitsdaten, anderen besonders geschützten Angaben und einer Schweigepflicht und jede Fassung des Vertrags zur " +
        "Auftragsverarbeitung und der Regeln zur Terminbuchung in den AGB, die Sie angenommen haben, mit Zeitpunkt und dem Namen und der Anschrift aus Ihrem Impressum.",
    ),
    p(
      "An Ihre Adresse für Benachrichtigungen senden wir E-Mails über Anfragen und über neue, geänderte und abgesagte Termine, einen Code, mit dem Sie die Adresse bestätigen, " +
        "und eine Nachricht, wenn wir einen Kalender 6 Stunden lang nicht lesen konnten.",
    ),
    p(
      "Verbinden Sie einen eigenen Kalender, ruft unser Server ihn regelmäßig über seine geheime Adresse ab, solange Sie Buchungen annehmen. " +
        "Aus dem Kalender speichern wir nur Beginn und Ende Ihrer belegten Zeiten und ob sie ganztägig sind, keine Titel, Orte oder Teilnehmer. " +
        "Zum Kalender selbst speichern wir außerdem den Namen, den Sie ihm geben, den Namen des Servers, einen Prüfwert der Adresse, " +
        "wie viele belegte Zeiten wir daraus gelesen haben, wann und mit welchem Ergebnis wir ihn zuletzt gelesen haben und technische Kennzeichen der Datei, " +
        "an denen wir eine Änderung erkennen. Die geheime Adresse speichern wir verschlüsselt und leeren sie, wenn Sie den Kalender entfernen oder Ihr Konto löschen. " +
        "Belegte Zeiten löschen wir zwei Tage, nachdem sie vorbei sind, und alle Zeiten eines Kalenders, den wir 30 Tage lang nicht lesen konnten, jeweils in der folgenden Nacht.",
    ),
    p("Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). Die Einstellungen bleiben, bis Sie sie ändern oder Ihr Konto löschen."),
  ];
}
