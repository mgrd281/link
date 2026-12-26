import type { AvvVersion } from "./avv-versions";
import { h2, h3, list, p, type LegalDoc } from "./blocks";
import { COMPANY } from "./company";

// Relative imports only: next.config.ts loads this through live-guard.ts.

/** Stands above the contract until bookings open (NEXT_PUBLIC_BOOKINGS). No part of a version. */
export const AVV_NOT_OPEN =
  "Die Terminbuchung ist noch nicht freigeschaltet: Diesen Vertrag können Sie erst ab ihrem Start annehmen, und erst ab dann setzen wir die Unternehmen in Anlage 2 dafür ein.";

/** One text per version. A version that was on the site is never changed (avv.test.ts holds its hash). */
const TEXTS: Readonly<Record<AvvVersion, LegalDoc>> = {
  "2026-12-25": [
    p("Fassung 2026-12-25"),
    p(
      "Dieser Vertrag gilt zwischen der Person oder dem Unternehmen, das im Impressum Ihrer Linkyo-Seite steht („Sie“; steht dort bei der Annahme noch nichts, gilt der Name, " +
        `den Sie dort zuerst eintragen), und ${COMPANY.name}, ${COMPANY.address}, ${COMPANY.email} („Linkyo“, „wir“). ` +
        "Nehmen Sie ihn für ein Unternehmen an, bestätigen Sie, dass Sie es vertreten dürfen.",
    ),

    h2("§ 1 Worum es geht"),
    p(
      "Besucher Ihrer Linkyo-Seite können Termine bei Ihnen buchen. Dafür verarbeiten wir ihre Angaben in Ihrem Auftrag. " +
        "Sie sind der Verantwortliche, wir sind der Auftragsverarbeiter. Welche Daten das sind, wozu wir sie verarbeiten und wie lange, steht in Anlage 1.",
    ),
    p("Der Vertrag gilt nur für die Terminbuchung. Er gilt nicht für das, was wir in eigener Verantwortung tun:"),
    list(
      "Ihr Konto;",
      "den Schutz unserer Seiten vor Missbrauch, auch die Grenzen, die für ganz Linkyo gelten, mit ihren Prüfwerten der IP-Adresse und der E-Mail-Adresse;",
      "das Ausliefern der Seiten;",
      "Eingriffe unseres Teams bei Missbrauch oder aus rechtlichen Gründen und das Protokoll über die Zugriffe unseres Teams;",
      "Meldungen rechtswidriger Inhalte;",
      "Zählungen ohne Personenbezug, mit denen wir den Betrieb überwachen. Sie erlauben uns, dafür die Zahl und den Stand Ihrer Buchungen zu zählen.",
    ),
    p(
      "Das beschreibt unsere Datenschutzerklärung. Über den Schutz vor Missbrauch informieren wir Ihre Besucher und erfüllen dabei ihre Rechte, " +
        "auch wenn eine Behörde uns und Sie dafür gemeinsam verantwortlich sieht.",
    ),

    h2("§ 2 Beginn und Ende"),
    p(
      "Der Vertrag beginnt, wenn Sie ihn in Ihrem Konto annehmen. Ohne Ihre Annahme nimmt Ihre Seite keine Buchungen an, " +
        "und Sie können keine Termine selbst eintragen und keinen Kalender verbinden. " +
        "Haben Sie vorher schon Termine eingetragen oder einen Kalender verbunden, gilt er ab der Annahme auch dafür. " +
        "Wir speichern jede Annahme mit Fassung, Zeitpunkt und dem Namen und der Anschrift aus Ihrem Impressum, bis Sie Ihr Konto löschen.",
    ),
    p(
      "Er gilt, solange wir Angaben Ihrer Besucher für Sie speichern. Sie können ihn jederzeit beenden, indem Sie die Terminbuchung ausschalten und uns schreiben. " +
        "Dann löschen wir die Angaben Ihrer Besucher, nachdem Sie sie exportieren konnten; künftige Termine sagen Sie vorher ab. " +
        "Der Vertrag endet spätestens, wenn Sie Ihr Konto löschen und § 10 erfüllt ist.",
    ),

    h2("§ 3 Ihre Weisungen"),
    p(
      "Wir verarbeiten die Angaben nur nach Ihren Weisungen. Ihre Weisungen sind dieser Vertrag, die Einstellungen in Ihrem Konto und das, was Sie dort tun, " +
        `zum Beispiel einen Termin absagen oder Angaben löschen. Weitere Weisungen geben Sie uns per E-Mail an ${COMPANY.email}. ` +
        "Weisungen per E-Mail bewahren wir auf, solange dieser Vertrag gilt.",
    ),
    p(
      "Zu Ihren Weisungen gehört auch, dass unser Team auf Ihre Bitte oder auf Bitte eines Besuchers eine Buchung sucht, Kontaktdaten öffnet, " +
        "eine E-Mail erneut sendet oder einen Termin absagt. Greifen wir ein, um Missbrauch zu verhindern oder eine rechtliche Pflicht zu erfüllen, " +
        "tun wir das in eigener Verantwortung und sagen es Ihnen, soweit wir dürfen.",
    ),
    p(
      "Ihre Weisungen gelten auch für Übermittlungen in ein Land außerhalb der EU und des Europäischen Wirtschaftsraums. " +
        "Mit diesem Vertrag weisen Sie uns an, die Unternehmen in Anlage 2 zu den dort genannten Bedingungen einzusetzen; andere Übermittlungen gibt es nur nach § 7.",
    ),
    p(
      "Verpflichtet uns ein Gesetz der EU oder eines Mitgliedstaats zu einer anderen Verarbeitung, teilen wir Ihnen das vorher mit, wenn das Gesetz es nicht verbietet. " +
        "Halten wir eine Weisung für rechtswidrig, sagen wir es Ihnen sofort und dürfen warten, bis Sie die Weisung bestätigen oder ändern.",
    ),

    h2("§ 4 Ihre Pflichten"),
    p(
      "Sie sind dafür verantwortlich, dass Sie die Angaben verarbeiten dürfen, und Sie informieren Ihre Besucher darüber. " +
        "Tragen Sie Termine selbst ein, informieren Sie diese Personen selbst (Art. 13 und 14 DSGVO). Sie fragen nur nach Angaben, die Sie für den Termin brauchen.",
    ),
    p(
      "Für Gesundheitsdaten und andere besondere Daten nach Art. 9 DSGVO dürfen Sie die Terminbuchung zurzeit nicht nutzen: nicht für Leistungen, " +
        "bei denen solche Daten anfallen, und nicht, um Ihre Besucher danach zu fragen. " +
        "Sie dürfen sie auch nicht nutzen, wenn Sie einer beruflichen Schweigepflicht nach § 203 StGB unterliegen. Näheres steht in den AGB.",
    ),
    p("Fällt Ihnen ein Fehler bei der Verarbeitung auf, sagen Sie es uns bitte sofort."),

    h2("§ 5 Vertraulichkeit"),
    p(
      "Zugang zu den Angaben Ihrer Besucher bekommen bei uns nur Personen, die ihn für ihre Aufgabe brauchen und die zur Vertraulichkeit verpflichtet sind. " +
        "Die Verpflichtung gilt auch, wenn ihre Arbeit für uns endet.",
    ),

    h2("§ 6 Sicherheit"),
    p("Wir schützen die Angaben mit den Maßnahmen in Anlage 3 (Art. 32 DSGVO). Wir dürfen sie ändern, wenn der Schutz dadurch nicht schwächer wird."),

    h2("§ 7 Unterauftragsverarbeiter"),
    p(
      "Sie erlauben uns, die Unternehmen in Anlage 2 einzusetzen. Mit ihnen haben wir Verträge, " +
        "die ihnen im Wesentlichen dieselben Pflichten zum Datenschutz auferlegen wie dieser Vertrag uns. Halten sie sich nicht daran, haften wir Ihnen dafür. " +
        "Den Teil dieser Verträge, der den Datenschutz regelt, zeigen wir Ihnen auf Anfrage.",
    ),
    p(
      "Welche Unternehmen diese Unternehmen selbst einsetzen, steht in ihren Listen (Anlage 2). " +
        "Erfahren wir von einer Änderung dort, die Ihre Angaben betrifft, sagen wir es Ihnen unverzüglich.",
    ),
    p(
      "Wollen wir ein weiteres Unternehmen einsetzen oder eines austauschen, veröffentlichen wir eine neue Fassung dieses Vertrags. " +
        "Wir informieren Sie mindestens 30 Tage vorher per E-Mail an die Adresse Ihres Kontos und nennen das Unternehmen, seine Aufgabe und seinen Sitz. " +
        `Bis dahin können Sie per E-Mail an ${COMPANY.email} widersprechen. Fällt ein Unternehmen plötzlich aus oder ist die Sicherheit in Gefahr, kann es schneller gehen. ` +
        "Dann sagen wir es Ihnen, bevor das neue Unternehmen Angaben bekommt, und Sie können sofort widersprechen.",
    ),
    p(
      "Widersprechen Sie, geben wir die Angaben Ihrer Besucher nicht an das neue Unternehmen. Finden wir keine andere Lösung, endet dieser Vertrag vor dem Wechsel: " +
        "Ihre Seite nimmt dann keine Buchungen mehr an, und wir löschen die Angaben, nachdem Sie sie exportieren konnten.",
    ),
    p(
      "Die neue Fassung zeigt Ihnen auch Ihr Konto. Nehmen Sie sie dort nicht an, nimmt Ihre Seite 30 Tage nach dem Erscheinen keine neuen Buchungen mehr an, " +
        "und Sie können keine Termine selbst eintragen und keinen Kalender verbinden.",
    ),
    p("Eine Übermittlung in ein Land außerhalb der EU und des Europäischen Wirtschaftsraums ist nur erlaubt, wenn die Bedingungen der Art. 44 bis 49 DSGVO erfüllt sind."),

    h2("§ 8 Unterstützung"),
    p(
      "In Ihrem Konto sehen Sie zu jeder Buchung den Termin, die Kontaktdaten und die Nachricht, können alle Buchungen als Datei exportieren und die Angaben zu vergangenen, " +
        "abgesagten, abgelehnten und verfallenen Buchungen löschen. Einen Termin, der noch bevorsteht, sagen Sie vorher ab. " +
        "Ändern können Sie die Angaben eines Besuchers dort nicht; schreiben Sie uns, dann berichtigen wir sie. " +
        "Reicht das nicht, um eine Anfrage eines Besuchers zu beantworten, helfen wir Ihnen. Wendet sich ein Besucher an uns, geben wir die Anfrage unverzüglich an Sie weiter. " +
        "Beantworten müssen Sie sie.",
    ),
    p("Wir helfen Ihnen auch mit den Informationen, die Sie für Ihre Pflichten nach Art. 32 bis 36 DSGVO brauchen, zum Beispiel für eine Datenschutz-Folgenabschätzung."),

    h2("§ 9 Wenn etwas passiert"),
    p(
      "Wird der Schutz der Angaben Ihrer Besucher verletzt, melden wir Ihnen das unverzüglich, nachdem wir davon erfahren haben, per E-Mail an die Adresse Ihres Kontos. " +
        "Das gilt auch, wenn es bei einem Unternehmen aus Anlage 2 passiert. " +
        "Wir sagen Ihnen, soweit wir es wissen, was passiert ist, welche Angaben und etwa wie viele Personen betroffen sind, " +
        `welche Folgen wahrscheinlich sind und was wir dagegen tun. Was wir noch nicht wissen, reichen wir nach. Fragen dazu beantworten wir unter ${COMPANY.email}. ` +
        "Ob Sie die Aufsichtsbehörde oder Ihre Besucher informieren müssen, entscheiden Sie.",
    ),

    h2("§ 10 Löschung und Rückgabe"),
    p(
      "Die Angaben Ihrer Besucher löschen wir nach den Fristen in Anlage 1. " +
        "Eine Kopie der Buchungen mit Termin, Kontaktdaten, Nachricht, Absagegrund, Verlauf, Sprache, " +
        "Zeitzone und E-Mail-Nachweisen bekommen Sie jederzeit über den Export in Ihrem Konto.",
    ),
    p(
      "Am Ende des Vertrags entscheiden Sie, ob wir die Angaben gleich löschen oder Ihnen vorher eine Kopie geben. Dann löschen wir auch die Einträge ohne Angaben zur Person. " +
        "Auf Wunsch bestätigen wir Ihnen die Löschung per E-Mail.",
    ),
    p(
      "Löschen Sie Ihr Konto, löschen wir Ihre Buchungen sofort. Exportieren Sie sie vorher, wenn Sie sie noch brauchen. " +
        "Steht ein Termin noch bevor, senden wir eine Absage, wenn wir zu diesem Termin schon eine E-Mail gesendet haben; die Angaben dafür bleiben, " +
        "bis diese E-Mail gesendet ist, längstens bis zum Ende des Termins.",
    ),
    p(
      "Sperren wir Ihr Konto, senden wir Ihnen auf Anfrage innerhalb von 30 Tagen eine Kopie der Buchungen und löschen Angaben auf Ihre Weisung. " +
        "Löschen wir Ihr Konto, bekommen Sie die Kopie vorher.",
    ),
    p("Länger bewahren wir Angaben nur auf, wenn ein Gesetz uns dazu verpflichtet."),

    h2("§ 11 Nachweise und Prüfungen"),
    p(
      "Wir geben Ihnen alle Informationen, die Sie brauchen, um nachzuweisen, dass die Pflichten aus Art. 28 DSGVO eingehalten werden. " +
        "Sie dürfen das auch prüfen oder durch einen Prüfer prüfen lassen, den Sie beauftragen. Wir wirken daran mit. " +
        "Meist genügt es, wenn wir Fragen und Unterlagen per E-Mail beantworten. Reicht das nicht, ist auch eine Prüfung vor Ort möglich. " +
        "Bitte melden Sie eine Prüfung rechtzeitig an, damit wir andere Kunden und ihre Daten dabei schützen können.",
    ),

    h2("§ 12 Schluss"),
    p(
      "Für den Schutz der Angaben Ihrer Besucher geht dieser Vertrag den AGB vor. Sonst gelten die AGB. " +
        "Die Rechte Ihrer Besucher nach der DSGVO, auch auf Schadensersatz (Art. 82), schränkt dieser Vertrag nicht ein. Es gilt deutsches Recht. " +
        "Ist ein Teil dieses Vertrags unwirksam, bleibt der Rest gültig.",
    ),

    h2("Anlage 1: Die Verarbeitung"),
    h3("Gegenstand und Zweck"),
    p(
      "Termine zwischen Ihnen und Ihren Besuchern vereinbaren und verwalten: buchen, anfragen, bestätigen, verschieben, absagen, daran erinnern und zeigen, " +
        "wer nicht erschienen ist.",
    ),
    h3("Was wir mit den Angaben tun"),
    list(
      "im Buchungsformular entgegennehmen und in der Datenbank speichern;",
      "Ihnen im Konto und dem Besucher über seinen Link den Termin anzeigen;",
      "E-Mails an Sie und an den Besucher senden, zum Teil mit einer Kalenderdatei;",
      "frühere Buchungen derselben E-Mail-Adresse bei Ihnen finden und zählen, wie oft jemand nicht erschienen ist;",
      "Zahlen zu Ihren Buchungen für Sie berechnen;",
      "auf Ihre Bitte oder auf Bitte eines Besuchers eine Buchung suchen, Kontaktdaten öffnen, eine E-Mail erneut senden oder einen Termin absagen (§ 3);",
      "als Datei ausgeben, wenn Sie exportieren, und als Kalender, wenn Sie Ihre Buchungen abonnieren;",
      "löschen.",
    ),
    h3("Wessen Daten"),
    list(
      "Besucher, die einen Termin buchen oder anfragen;",
      "Personen, deren Termin Sie selbst eintragen;",
      "Personen, die in einem Kalender stehen, den Sie verbinden.",
    ),
    h3("Welche Daten"),
    list(
      "Name und E-Mail-Adresse;",
      "Telefonnummer, wenn Sie danach fragen;",
      "Adresse, wenn Sie zum Besucher kommen;",
      "Nachricht des Besuchers, wenn Sie das Feld einschalten;",
      "bei Terminen, die Sie selbst eintragen: was Sie dort eingeben, auch Ihre eigene Notiz; nötig ist nur der Name;",
      "Grund einer Absage, wenn der Besucher einen nennt;",
      "Sprache und Zeitzone;",
      "Termin: Leistung, Dauer, Preis, Ort, Beginn, Ende, Buchungsnummer, Stand (auch „nicht erschienen“) und Verlauf;",
      "Prüfwerte der E-Mail-Adresse (einer nur für Ihr Konto, einer für die Grenzen auf ganz Linkyo) und ein Prüfwert über alle Angaben der Buchung;",
      "zu jeder E-Mail Art, Zeitpunkt, Zustellung und die Nummer beim E-Mail-Dienstleister, und ihr Inhalt, bis sie gesendet ist oder nicht mehr gesendet wird;",
      "aus einem Kalender, den Sie verbinden: Beginn und Ende belegter Zeiten und ob sie ganztägig sind. " +
        "Den übrigen Inhalt der Kalenderdatei liest der Server nur im Arbeitsspeicher und speichert ihn nicht;",
      "zum Kalender selbst: der Name, den Sie ihm geben, der Name des Servers, ein Prüfwert der Adresse, wie viele belegte Zeiten wir daraus gelesen haben, " +
        "wann und mit welchem Ergebnis wir ihn zuletzt gelesen haben und technische Kennzeichen der Datei, an denen wir eine Änderung erkennen.",
    ),
    p("Nicht dazu gehören besondere Daten nach Art. 9 DSGVO (§ 4) und Zahlungsdaten."),
    h3("Fristen"),
    list(
      "Angaben zu einem Termin: 30, 90 oder 365 Tage nach seinem Ende. Die Frist wählen Sie, voreingestellt sind 90 Tage. " +
        "Es gilt die Frist, die bei der Buchung eingestellt war. Verkürzen Sie sie danach, gilt das auch für frühere Termine; verlängern Sie sie, gilt das nur für neue Buchungen.",
      "Angaben zu einem abgesagten Termin: 30 Tage nach der Absage. Liegt der abgesagte Termin dann noch in der Zukunft, bleibt bis dahin ein Eintrag ohne Angaben zur Person.",
      "Abgelehnte und verfallene Anfragen: 30 Tage.",
      "Reservierungen, die nie mit dem Code bestätigt wurden: ein Tag, nachdem sie verfallen sind.",
      "Reservierungen, die bestätigt wurden, aber nicht mehr zustande kamen, weil Ihnen zu wenig Zeit für eine Antwort blieb: 30 Tage.",
      "E-Mails, die zu keiner gespeicherten Buchung mehr gehören: ohne ihren Inhalt noch 7 Tage, bei Link-Anfragen mit dem Prüfwert der E-Mail-Adresse.",
      "Belegte Zeiten aus Ihrem Kalender: zwei Tage, nachdem sie vorbei sind; alle Zeiten eines Kalenders, wenn wir ihn 30 Tage lang nicht lesen konnten.",
      "Beim E-Mail-Dienstleister (Anlage 2): Adresse des Empfängers, Betreff und Zustellung, solange wir unsere Absender-Domain dort nutzen; auf Ihre Weisung früher.",
    ),
    p(
      "In unserer Datenbank löschen wir einmal in jeder Nacht, deshalb kann es bis zu einen Tag länger dauern. " +
        "Von einem vergangenen Termin bleibt ein Eintrag ohne Angaben zur Person (Leistung, Dauer, Preis, Ort, Zeit, Stand, Sprache, Verlauf und Buchungsnummer), " +
        "bis Sie Ihr Konto löschen.",
    ),

    h2("Anlage 2: Unterauftragsverarbeiter"),
    list(
      // eslint-disable-next-line linkyo/no-raw-design-values -- a street address, not a colour
      "Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, USA: Server der Website und der Buchungsseiten in der Region Frankfurt am Main (fra1). " +
        "Ausgeliefert werden die Seiten über das weltweite Netz von Vercel; eine Anfrage läuft dabei über einen Standort in der Nähe des Besuchers. " +
        "Über diese Server laufen die Angaben aus Anlage 1. Protokolle und Betriebsdaten kann Vercel auch in anderen Ländern verarbeiten, vor allem in den USA. " +
        "Grundlage für die Übermittlung in ein Land außerhalb der EU: " +
        "Angemessenheitsbeschluss der EU-Kommission zum EU-US Data Privacy Framework (Durchführungsbeschluss (EU) 2023/1795), nach dem Vercel Inc. zertifiziert ist, " +
        "dazu die Standardvertragsklauseln der EU-Kommission (Durchführungsbeschluss (EU) 2021/914, Modul 3). Eigene Unterauftragsverarbeiter: https://security.vercel.com",
      "Supabase Pte. Ltd., 65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513, Singapur: Datenbank in der Region Frankfurt am Main. " +
        "Dort sind die Angaben aus Anlage 1 gespeichert. Protokolle und Betriebsdaten kann Supabase auch in anderen Ländern verarbeiten, vor allem in den USA. " +
        "Grundlage für die Übermittlung in ein Land außerhalb der EU: Standardvertragsklauseln der EU-Kommission (Durchführungsbeschluss (EU) 2021/914, Modul 3). " +
        "Eigene Unterauftragsverarbeiter: https://supabase.com/legal/customer-resources/subprocessor-list",
      "Scaleway S.A.S., 8 rue de la Ville l'Évêque, 75008 Paris, Frankreich: Versand der E-Mails zu Terminen mit dem Dienst Transactional Email in der Region Paris (fr-par). " +
        "Er bekommt die Adresse des Empfängers, den Namen des Absenders, eine Antwortadresse, wenn Sie sie zeigen, den Betreff, " +
        "den Text mit dem persönlichen Link und Code und die Kalenderdatei. Eigene Unterauftragsverarbeiter: https://www.scaleway.com/en/subprocessorlist/",
    ),
    p("Ihre eigenen Anbieter für E-Mail und Kalender gehören nicht dazu. Die wählen Sie selbst."),

    h2("Anlage 3: Technische und organisatorische Maßnahmen"),
    h3("Wer an die Angaben kommt"),
    list(
      "Jeder Creator kann nur seine eigenen Buchungen lesen. Das prüft die Datenbank bei jeder Abfrage: mit Row Level Security und in den Funktionen, " +
        "über die das Konto seine Buchungen liest.",
      "Creator und Besucher können die Tabellen nicht direkt ändern, nur über Funktionen, die die Berechtigung prüfen.",
      "Creator melden sich mit einem 6-stelligen Code oder einem einmal gültigen Link an, die wir an ihre E-Mail-Adresse senden. " +
        "Konten mit Passwort können sich auch damit anmelden; die iPhone-App nutzt einen Einmal-Link.",
      "Besucher öffnen ihre Buchung mit einem persönlichen Link oder mit Buchungsnummer und Code. Link und Code speichert unsere Datenbank nicht. " +
        "Nach wenigen falschen Codes zu einer Buchungsnummer nehmen wir von demselben Anschluss eine Zeit lang keine weiteren an.",
      "Direkt nach der Buchung steht eine Quittung in der Adresse der Seite. " +
        "Sie zeigt eine Stunde lang den Termin und die gekürzte E-Mail-Adresse (zwei Minuten lang die vollständige) und erlaubt keine Änderung.",
      "In unserem Team sehen nur bestimmte Rollen Buchungen, Namen und E-Mail-Adresse dabei gekürzt.",
      "Name, E-Mail-Adresse und Telefonnummer eines Besuchers öffnen nur Inhaber und Administratoren des Teams: mit einem frischen Code aus einer Authenticator-App, " +
        "mit einem Grund aus einer festen Liste und nur begrenzt oft. Adresse und Nachricht des Besuchers zeigt der Teambereich nie.",
    ),
    h3("Wie die Angaben geschützt sind"),
    list(
      "Den Bestätigungscode für eine Buchung speichert die Datenbank als Hash (SHA-256). " +
        "Im Klartext steht er nur in der wartenden E-Mail, bis sie gesendet ist oder nicht mehr gesendet wird.",
      "Für Grenzen und Zähler nutzen wir Prüfwerte (HMAC-SHA-256) statt der IP-Adresse und der E-Mail-Adresse. Der Prüfwert der IP-Adresse ist jeden Tag ein anderer.",
      "Die geheime Adresse eines verbundenen Kalenders liegt verschlüsselt im Tresor der Datenbank (Supabase Vault).",
      "Den E-Mail-Dienstleister und verbundene Kalender ruft unser Server nur über HTTPS auf.",
      "Der persönliche Link steht in der Adresse hinter dem Zeichen „#“. Diesen Teil sendet ein Browser nicht mit, wenn er die Seite abruft.",
      "Die Buchungsseiten laden nichts von Dritten. Eine Sicherheitsregel (Content Security Policy) lässt Skripte dort nur mit unserem eigenen Server sprechen.",
      "Buchungen und Änderungen, die eine fremde Website im Browser auslöst, lehnt der Server ab.",
      "Nach Angaben der Unternehmen in Anlage 2: Vercel und Supabase verschlüsseln gespeicherte Daten (AES-256) und die Übertragung (TLS). " +
        "Scaleway verschlüsselt den Inhalt der E-Mails, solange es ihn verarbeitet, und in Sicherungskopien.",
      "Schlägt eine Anfrage fehl, steht im Fehlerprotokoll nur, welche Funktion es war und welche Art von Fehler, nie der Name oder die Adresse eines Besuchers.",
    ),
    h3("Sparsam von Anfang an"),
    list(
      "Telefonnummer und Nachricht fragt das Formular nur ab, wenn der Creator es einschaltet, eine Adresse nur für Hausbesuche.",
      "Der abonnierte Kalender zeigt Leistung und Vornamen nur, wenn der Creator es einschaltet, und nie E-Mail-Adresse, Telefonnummer, Adresse oder Nachricht. " +
        "Das gilt nicht für die Kalenderdatei an E-Mails an den Creator: Sie enthält immer Leistung, Ort und den vollständigen Namen, bei einem Hausbesuch auch die Adresse.",
      "Der Inhalt einer E-Mail wird aus der Datenbank gelöscht, sobald sie gesendet ist.",
      "Die Fristen aus Anlage 1 setzt ein Löschlauf um, der jede Nacht von selbst startet.",
    ),
    h3("Was sich nachvollziehen lässt"),
    list(
      "Jede Buchung hat einen Verlauf: was wann geschah und ob der Besucher, der Creator, unser Team oder das System es tat.",
      "Öffnet unser Team Kontaktdaten, sucht es nach einer E-Mail-Adresse, sendet es eine E-Mail erneut oder sagt es einen Termin ab, steht das im Protokoll des Teams, " +
        "ohne Namen, Adresse oder Worte des Besuchers. Das Protokoll unseres Teams über Buchungen löschen wir nach 12 Monaten.",
    ),
    h3("Damit es zuverlässig läuft"),
    list(
      "Die Datenbank selbst verhindert, dass eine Zeit doppelt gebucht wird.",
      "E-Mails, die nicht gleich hinausgehen, versucht ein Auftrag erneut, der alle paar Minuten läuft. Ob dieser Auftrag läuft, zeigt uns eine Übersicht.",
      "Je Anschluss, E-Mail-Adresse und Creator gelten Grenzen gegen massenhafte Buchungen.",
      "Zugriffsregeln und Funktionen der Datenbank haben automatische Tests. Sie laufen gegen eine lokale Datenbank, nicht gegen die echte.",
    ),
  ],
  "2027-01-15": [
    p("Fassung 2027-01-15"),
    p(
      "Dieser Vertrag gilt zwischen der Person oder dem Unternehmen, das im Impressum Ihrer Linkyo-Seite steht („Sie“; steht dort bei der Annahme noch nichts, gilt der Name, " +
        `den Sie dort zuerst eintragen), und ${COMPANY.name}, ${COMPANY.address}, ${COMPANY.email} („Linkyo“, „wir“). ` +
        "Nehmen Sie ihn für ein Unternehmen an, bestätigen Sie, dass Sie es vertreten dürfen.",
    ),

    h2("§ 1 Worum es geht"),
    p(
      "Besucher Ihrer Linkyo-Seite können Termine bei Ihnen buchen. Dafür verarbeiten wir ihre Angaben in Ihrem Auftrag. " +
        "Sie sind der Verantwortliche, wir sind der Auftragsverarbeiter. Welche Daten das sind, wozu wir sie verarbeiten und wie lange, steht in Anlage 1.",
    ),
    p("Der Vertrag gilt nur für die Terminbuchung. Er gilt nicht für das, was wir in eigener Verantwortung tun:"),
    list(
      "Ihr Konto;",
      "den Schutz unserer Seiten vor Missbrauch, auch die Grenzen, die für ganz Linkyo gelten, mit ihren Prüfwerten der IP-Adresse und der E-Mail-Adresse;",
      "das Ausliefern der Seiten;",
      "Eingriffe unseres Teams bei Missbrauch oder aus rechtlichen Gründen und das Protokoll über die Zugriffe unseres Teams;",
      "Meldungen rechtswidriger Inhalte;",
      "Nachweise über bezahlte Buchungen und Widerrufe, nachdem Sie Ihr Konto gelöscht haben (§ 10), und Widerrufe, die wir keinem Creator zuordnen können;",
      "Zählungen ohne Personenbezug, mit denen wir den Betrieb überwachen. Sie erlauben uns, dafür die Zahl und den Stand Ihrer Buchungen zu zählen.",
    ),
    p(
      "Das beschreibt unsere Datenschutzerklärung. Über den Schutz vor Missbrauch informieren wir Ihre Besucher und erfüllen dabei ihre Rechte, " +
        "auch wenn eine Behörde uns und Sie dafür gemeinsam verantwortlich sieht.",
    ),

    h2("§ 2 Beginn und Ende"),
    p(
      "Der Vertrag beginnt, wenn Sie ihn in Ihrem Konto annehmen. Ohne Ihre Annahme nimmt Ihre Seite keine Buchungen an, " +
        "und Sie können keine Termine selbst eintragen und keinen Kalender verbinden. " +
        "Haben Sie vorher schon Termine eingetragen oder einen Kalender verbunden, gilt er ab der Annahme auch dafür. " +
        "Wir speichern jede Annahme mit Fassung, Zeitpunkt und dem Namen und der Anschrift aus Ihrem Impressum, bis Sie Ihr Konto löschen.",
    ),
    p(
      "Er gilt, solange wir Angaben Ihrer Besucher für Sie speichern. Sie können ihn jederzeit beenden, indem Sie die Terminbuchung ausschalten und uns schreiben. " +
        "Dann löschen wir die Angaben Ihrer Besucher, nachdem Sie sie exportieren konnten; künftige Termine sagen Sie vorher ab. " +
        "Der Vertrag endet spätestens, wenn Sie Ihr Konto löschen und § 10 erfüllt ist.",
    ),

    h2("§ 3 Ihre Weisungen"),
    p(
      "Wir verarbeiten die Angaben nur nach Ihren Weisungen. Ihre Weisungen sind dieser Vertrag, die Einstellungen in Ihrem Konto und das, was Sie dort tun, " +
        `zum Beispiel einen Termin absagen oder Angaben löschen. Weitere Weisungen geben Sie uns per E-Mail an ${COMPANY.email}. ` +
        "Weisungen per E-Mail bewahren wir auf, solange dieser Vertrag gilt.",
    ),
    p(
      "Zu Ihren Weisungen gehört auch, dass unser Team auf Ihre Bitte oder auf Bitte eines Besuchers eine Buchung sucht, Kontaktdaten öffnet, " +
        "eine E-Mail erneut sendet oder einen Termin absagt. " +
        "Sie weisen uns auch an, Widerrufe Ihrer Besucher für Sie entgegenzunehmen, den Eingang zu bestätigen, sie an Sie weiterzugeben und den Termin abzusagen, " +
        "wenn der Widerruf sicher zu ihm passt. Greifen wir ein, um Missbrauch zu verhindern oder eine rechtliche Pflicht zu erfüllen, " +
        "tun wir das in eigener Verantwortung und sagen es Ihnen, soweit wir dürfen.",
    ),
    p(
      "Ihre Weisungen gelten auch für Übermittlungen in ein Land außerhalb der EU und des Europäischen Wirtschaftsraums. " +
        "Mit diesem Vertrag weisen Sie uns an, die Unternehmen in Anlage 2 zu den dort genannten Bedingungen einzusetzen; andere Übermittlungen gibt es nur nach § 7.",
    ),
    p(
      "Verpflichtet uns ein Gesetz der EU oder eines Mitgliedstaats zu einer anderen Verarbeitung, teilen wir Ihnen das vorher mit, wenn das Gesetz es nicht verbietet. " +
        "Halten wir eine Weisung für rechtswidrig, sagen wir es Ihnen sofort und dürfen warten, bis Sie die Weisung bestätigen oder ändern.",
    ),

    h2("§ 4 Ihre Pflichten"),
    p(
      "Sie sind dafür verantwortlich, dass Sie die Angaben verarbeiten dürfen, und Sie informieren Ihre Besucher darüber. " +
        "Tragen Sie Termine selbst ein, informieren Sie diese Personen selbst (Art. 13 und 14 DSGVO). Sie fragen nur nach Angaben, die Sie für den Termin brauchen.",
    ),
    p(
      "Für Gesundheitsdaten und andere besondere Daten nach Art. 9 DSGVO dürfen Sie die Terminbuchung zurzeit nicht nutzen: nicht für Leistungen, " +
        "bei denen solche Daten anfallen, und nicht, um Ihre Besucher danach zu fragen. " +
        "Sie dürfen sie auch nicht nutzen, wenn Sie einer beruflichen Schweigepflicht nach § 203 StGB unterliegen. Näheres steht in den AGB.",
    ),
    p("Fällt Ihnen ein Fehler bei der Verarbeitung auf, sagen Sie es uns bitte sofort."),

    h2("§ 5 Vertraulichkeit"),
    p(
      "Zugang zu den Angaben Ihrer Besucher bekommen bei uns nur Personen, die ihn für ihre Aufgabe brauchen und die zur Vertraulichkeit verpflichtet sind. " +
        "Die Verpflichtung gilt auch, wenn ihre Arbeit für uns endet.",
    ),

    h2("§ 6 Sicherheit"),
    p("Wir schützen die Angaben mit den Maßnahmen in Anlage 3 (Art. 32 DSGVO). Wir dürfen sie ändern, wenn der Schutz dadurch nicht schwächer wird."),

    h2("§ 7 Unterauftragsverarbeiter"),
    p(
      "Sie erlauben uns, die Unternehmen in Anlage 2 einzusetzen. Mit ihnen haben wir Verträge, " +
        "die ihnen im Wesentlichen dieselben Pflichten zum Datenschutz auferlegen wie dieser Vertrag uns. Halten sie sich nicht daran, haften wir Ihnen dafür. " +
        "Den Teil dieser Verträge, der den Datenschutz regelt, zeigen wir Ihnen auf Anfrage.",
    ),
    p(
      "Welche Unternehmen diese Unternehmen selbst einsetzen, steht in ihren Listen (Anlage 2). " +
        "Erfahren wir von einer Änderung dort, die Ihre Angaben betrifft, sagen wir es Ihnen unverzüglich.",
    ),
    p(
      "Wollen wir ein weiteres Unternehmen einsetzen oder eines austauschen, veröffentlichen wir eine neue Fassung dieses Vertrags. " +
        "Wir informieren Sie mindestens 30 Tage vorher per E-Mail an die Adresse Ihres Kontos und nennen das Unternehmen, seine Aufgabe und seinen Sitz. " +
        `Bis dahin können Sie per E-Mail an ${COMPANY.email} widersprechen. Fällt ein Unternehmen plötzlich aus oder ist die Sicherheit in Gefahr, kann es schneller gehen. ` +
        "Dann sagen wir es Ihnen, bevor das neue Unternehmen Angaben bekommt, und Sie können sofort widersprechen.",
    ),
    p(
      "Widersprechen Sie, geben wir die Angaben Ihrer Besucher nicht an das neue Unternehmen. Finden wir keine andere Lösung, endet dieser Vertrag vor dem Wechsel: " +
        "Ihre Seite nimmt dann keine Buchungen mehr an, und wir löschen die Angaben, nachdem Sie sie exportieren konnten.",
    ),
    p(
      "Die neue Fassung zeigt Ihnen auch Ihr Konto. Nehmen Sie sie dort nicht an, nimmt Ihre Seite 30 Tage nach dem Erscheinen keine neuen Buchungen mehr an, " +
        "und Sie können keine Termine selbst eintragen und keinen Kalender verbinden.",
    ),
    p("Eine Übermittlung in ein Land außerhalb der EU und des Europäischen Wirtschaftsraums ist nur erlaubt, wenn die Bedingungen der Art. 44 bis 49 DSGVO erfüllt sind."),

    h2("§ 8 Unterstützung"),
    p(
      "In Ihrem Konto sehen Sie zu jeder Buchung den Termin, die Kontaktdaten und die Nachricht, können alle Buchungen als Datei exportieren und die Angaben zu vergangenen, " +
        "abgesagten, abgelehnten und verfallenen Buchungen löschen. Nachweise über bezahlte Buchungen und Widerrufe bleiben dabei bis zu ihrer Frist bestehen (Anlage 1). " +
        "Einen Termin, der noch bevorsteht, sagen Sie vorher ab. " +
        "Ändern können Sie die Angaben eines Besuchers dort nicht; schreiben Sie uns, dann berichtigen wir sie. " +
        "Reicht das nicht, um eine Anfrage eines Besuchers zu beantworten, helfen wir Ihnen. Wendet sich ein Besucher an uns, geben wir die Anfrage unverzüglich an Sie weiter. " +
        "Beantworten müssen Sie sie.",
    ),
    p("Wir helfen Ihnen auch mit den Informationen, die Sie für Ihre Pflichten nach Art. 32 bis 36 DSGVO brauchen, zum Beispiel für eine Datenschutz-Folgenabschätzung."),

    h2("§ 9 Wenn etwas passiert"),
    p(
      "Wird der Schutz der Angaben Ihrer Besucher verletzt, melden wir Ihnen das unverzüglich, nachdem wir davon erfahren haben, per E-Mail an die Adresse Ihres Kontos. " +
        "Das gilt auch, wenn es bei einem Unternehmen aus Anlage 2 passiert. " +
        "Wir sagen Ihnen, soweit wir es wissen, was passiert ist, welche Angaben und etwa wie viele Personen betroffen sind, " +
        `welche Folgen wahrscheinlich sind und was wir dagegen tun. Was wir noch nicht wissen, reichen wir nach. Fragen dazu beantworten wir unter ${COMPANY.email}. ` +
        "Ob Sie die Aufsichtsbehörde oder Ihre Besucher informieren müssen, entscheiden Sie.",
    ),

    h2("§ 10 Löschung und Rückgabe"),
    p(
      "Die Angaben Ihrer Besucher löschen wir nach den Fristen in Anlage 1. " +
        "Eine Kopie der Buchungen mit Termin, Kontaktdaten, Nachricht, Absagegrund, Verlauf, Sprache, " +
        "Zeitzone, E-Mail-Nachweisen, Widerrufen und den Nachweisen über bezahlte Buchungen bekommen Sie jederzeit über den Export in Ihrem Konto.",
    ),
    p(
      "Am Ende des Vertrags entscheiden Sie, ob wir die Angaben gleich löschen oder Ihnen vorher eine Kopie geben. Dann löschen wir auch die Einträge ohne Angaben zur Person. " +
        "Auf Wunsch bestätigen wir Ihnen die Löschung per E-Mail.",
    ),
    p(
      "Löschen Sie Ihr Konto, löschen wir Ihre Buchungen sofort. Exportieren Sie sie vorher, wenn Sie sie noch brauchen. " +
        "Steht ein Termin noch bevor, senden wir eine Absage, wenn wir zu diesem Termin schon eine E-Mail gesendet haben; die Angaben dafür bleiben, " +
        "bis diese E-Mail gesendet ist, längstens bis zum Ende des Termins. " +
        "Nachweise über bezahlte Buchungen und Widerrufe behalten wir dann ohne Namen und E-Mail-Adresse Ihrer Besucher bis zu ihrer Frist, in eigener Verantwortung, " +
        "um einen späten Widerruf noch an Sie weiterzugeben (Art. 6 Abs. 1 lit. f DSGVO). Geht danach ein Widerruf ein, verarbeiten wir ihn dafür ebenso.",
    ),
    p(
      "Sperren wir Ihr Konto, senden wir Ihnen auf Anfrage innerhalb von 30 Tagen eine Kopie der Buchungen und löschen Angaben auf Ihre Weisung. " +
        "Löschen wir Ihr Konto, bekommen Sie die Kopie vorher.",
    ),
    p("Sonst bewahren wir Angaben nur länger auf, wenn ein Gesetz uns dazu verpflichtet."),

    h2("§ 11 Nachweise und Prüfungen"),
    p(
      "Wir geben Ihnen alle Informationen, die Sie brauchen, um nachzuweisen, dass die Pflichten aus Art. 28 DSGVO eingehalten werden. " +
        "Sie dürfen das auch prüfen oder durch einen Prüfer prüfen lassen, den Sie beauftragen. Wir wirken daran mit. " +
        "Meist genügt es, wenn wir Fragen und Unterlagen per E-Mail beantworten. Reicht das nicht, ist auch eine Prüfung vor Ort möglich. " +
        "Bitte melden Sie eine Prüfung rechtzeitig an, damit wir andere Kunden und ihre Daten dabei schützen können.",
    ),

    h2("§ 12 Schluss"),
    p(
      "Für den Schutz der Angaben Ihrer Besucher geht dieser Vertrag den AGB vor. Sonst gelten die AGB. " +
        "Die Rechte Ihrer Besucher nach der DSGVO, auch auf Schadensersatz (Art. 82), schränkt dieser Vertrag nicht ein. Es gilt deutsches Recht. " +
        "Ist ein Teil dieses Vertrags unwirksam, bleibt der Rest gültig.",
    ),

    h2("Anlage 1: Die Verarbeitung"),
    h3("Gegenstand und Zweck"),
    p(
      "Termine zwischen Ihnen und Ihren Besuchern vereinbaren und verwalten: buchen, anfragen, bestätigen, verschieben, absagen, widerrufen, daran erinnern und zeigen, " +
        "wer nicht erschienen ist.",
    ),
    h3("Was wir mit den Angaben tun"),
    list(
      "im Buchungsformular entgegennehmen und in der Datenbank speichern;",
      "Ihnen im Konto und dem Besucher über seinen Link den Termin anzeigen;",
      "E-Mails an Sie und an den Besucher senden, zum Teil mit einer Kalenderdatei;",
      "frühere Buchungen derselben E-Mail-Adresse bei Ihnen finden und zählen, wie oft jemand nicht erschienen ist;",
      "Zahlen zu Ihren Buchungen für Sie berechnen;",
      "auf Ihre Bitte oder auf Bitte eines Besuchers eine Buchung suchen, Kontaktdaten öffnen, eine E-Mail erneut senden oder einen Termin absagen (§ 3);",
      "als Datei ausgeben, wenn Sie exportieren, und als Kalender, wenn Sie Ihre Buchungen abonnieren;",
      "bei bezahlten Terminen festhalten, was vereinbart und erklärt wurde, und Widerrufe entgegennehmen, bestätigen und an Sie weitergeben;",
      "löschen.",
    ),
    h3("Wessen Daten"),
    list(
      "Besucher, die einen Termin buchen oder anfragen;",
      "Personen, deren Termin Sie selbst eintragen;",
      "Personen, die in einem Kalender stehen, den Sie verbinden.",
    ),
    h3("Welche Daten"),
    list(
      "Name und E-Mail-Adresse;",
      "Telefonnummer, wenn Sie danach fragen;",
      "Adresse, wenn Sie zum Besucher kommen;",
      "Nachricht des Besuchers, wenn Sie das Feld einschalten;",
      "bei Terminen, die Sie selbst eintragen: was Sie dort eingeben, auch Ihre eigene Notiz; nötig ist nur der Name;",
      "Grund einer Absage, wenn der Besucher einen nennt;",
      "Sprache und Zeitzone;",
      "Termin: Leistung, Dauer, Preis, Ort, Beginn, Ende, Buchungsnummer, Stand (auch „nicht erschienen“) und Verlauf;",
      "Nachweis über eine bezahlte Buchung: Name, E-Mail-Adresse, Buchungsnummer, Leistung, Dauer, Preis, Termin, Ihre damaligen Angaben und Bedingungen " +
        "und die Erklärung des Besuchers zum Beginn vor Ablauf der Widerrufsfrist, mit Zeitpunkt;",
      "Widerruf: Name, E-Mail-Adresse, was der Besucher zum Vertrag schreibt, Zeitpunkt des Eingangs und was daraus wurde;",
      "Prüfwerte der E-Mail-Adresse (einer nur für Ihr Konto, einer für die Grenzen auf ganz Linkyo) und ein Prüfwert über alle Angaben der Buchung;",
      "zu jeder E-Mail Art, Zeitpunkt, Zustellung und die Nummer beim E-Mail-Dienstleister, und ihr Inhalt, bis sie gesendet ist oder nicht mehr gesendet wird;",
      "aus einem Kalender, den Sie verbinden: Beginn und Ende belegter Zeiten und ob sie ganztägig sind. " +
        "Den übrigen Inhalt der Kalenderdatei liest der Server nur im Arbeitsspeicher und speichert ihn nicht;",
      "zum Kalender selbst: der Name, den Sie ihm geben, der Name des Servers, ein Prüfwert der Adresse, wie viele belegte Zeiten wir daraus gelesen haben, " +
        "wann und mit welchem Ergebnis wir ihn zuletzt gelesen haben und technische Kennzeichen der Datei, an denen wir eine Änderung erkennen.",
    ),
    p("Nicht dazu gehören besondere Daten nach Art. 9 DSGVO (§ 4) und Zahlungsdaten."),
    h3("Fristen"),
    list(
      "Angaben zu einem Termin: 30, 90 oder 365 Tage nach seinem Ende. Die Frist wählen Sie, voreingestellt sind 90 Tage. " +
        "Es gilt die Frist, die bei der Buchung eingestellt war. Verkürzen Sie sie danach, gilt das auch für frühere Termine; verlängern Sie sie, gilt das nur für neue Buchungen.",
      "Angaben zu einem abgesagten Termin: 30 Tage nach der Absage. Liegt der abgesagte Termin dann noch in der Zukunft, bleibt bis dahin ein Eintrag ohne Angaben zur Person.",
      "Abgelehnte und verfallene Anfragen: 30 Tage.",
      "Nachweise über bezahlte Buchungen: 13 Monate nach Vertragsschluss; Widerrufe: 13 Monate nach Eingang. " +
        "So lange lässt sich ein Vertrag im längsten Fall widerrufen (12 Monate und 14 Tage) und abwickeln. " +
        "Wird aus einer Anfrage kein Vertrag, löschen wir den Nachweis nach 30 Tagen.",
      "Reservierungen, die nie mit dem Code bestätigt wurden: ein Tag, nachdem sie verfallen sind.",
      "Reservierungen, die bestätigt wurden, aber nicht mehr zustande kamen, weil Ihnen zu wenig Zeit für eine Antwort blieb: 30 Tage.",
      "E-Mails, die zu keiner gespeicherten Buchung mehr gehören: ohne ihren Inhalt noch 7 Tage, bei Link-Anfragen mit dem Prüfwert der E-Mail-Adresse.",
      "Belegte Zeiten aus Ihrem Kalender: zwei Tage, nachdem sie vorbei sind; alle Zeiten eines Kalenders, wenn wir ihn 30 Tage lang nicht lesen konnten.",
      "Beim E-Mail-Dienstleister (Anlage 2): Adresse des Empfängers, Betreff und Zustellung, solange wir unsere Absender-Domain dort nutzen; auf Ihre Weisung früher.",
    ),
    p(
      "In unserer Datenbank löschen wir einmal in jeder Nacht, deshalb kann es bis zu einen Tag länger dauern. " +
        "Von einem vergangenen Termin bleibt ein Eintrag ohne Angaben zur Person (Leistung, Dauer, Preis, Ort, Zeit, Stand, Sprache, Verlauf und Buchungsnummer), " +
        "bis Sie Ihr Konto löschen.",
    ),

    h2("Anlage 2: Unterauftragsverarbeiter"),
    list(
      // eslint-disable-next-line linkyo/no-raw-design-values -- a street address, not a colour
      "Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, USA: Server der Website und der Buchungsseiten in der Region Frankfurt am Main (fra1). " +
        "Ausgeliefert werden die Seiten über das weltweite Netz von Vercel; eine Anfrage läuft dabei über einen Standort in der Nähe des Besuchers. " +
        "Über diese Server laufen die Angaben aus Anlage 1. Protokolle und Betriebsdaten kann Vercel auch in anderen Ländern verarbeiten, vor allem in den USA. " +
        "Grundlage für die Übermittlung in ein Land außerhalb der EU: " +
        "Angemessenheitsbeschluss der EU-Kommission zum EU-US Data Privacy Framework (Durchführungsbeschluss (EU) 2023/1795), nach dem Vercel Inc. zertifiziert ist, " +
        "dazu die Standardvertragsklauseln der EU-Kommission (Durchführungsbeschluss (EU) 2021/914, Modul 3). Eigene Unterauftragsverarbeiter: https://security.vercel.com",
      "Supabase Pte. Ltd., 65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513, Singapur: Datenbank in der Region Frankfurt am Main. " +
        "Dort sind die Angaben aus Anlage 1 gespeichert. Protokolle und Betriebsdaten kann Supabase auch in anderen Ländern verarbeiten, vor allem in den USA. " +
        "Grundlage für die Übermittlung in ein Land außerhalb der EU: Standardvertragsklauseln der EU-Kommission (Durchführungsbeschluss (EU) 2021/914, Modul 3). " +
        "Eigene Unterauftragsverarbeiter: https://supabase.com/legal/customer-resources/subprocessor-list",
      "Scaleway S.A.S., 8 rue de la Ville l'Évêque, 75008 Paris, Frankreich: Versand der E-Mails zu Terminen mit dem Dienst Transactional Email in der Region Paris (fr-par). " +
        "Er bekommt die Adresse des Empfängers, den Namen des Absenders, eine Antwortadresse, wenn Sie sie zeigen, den Betreff, " +
        "den Text mit dem persönlichen Link und Code und die Kalenderdatei. Eigene Unterauftragsverarbeiter: https://www.scaleway.com/en/subprocessorlist/",
    ),
    p("Ihre eigenen Anbieter für E-Mail und Kalender gehören nicht dazu. Die wählen Sie selbst."),

    h2("Anlage 3: Technische und organisatorische Maßnahmen"),
    h3("Wer an die Angaben kommt"),
    list(
      "Jeder Creator kann nur seine eigenen Buchungen lesen. Das prüft die Datenbank bei jeder Abfrage: mit Row Level Security und in den Funktionen, " +
        "über die das Konto seine Buchungen liest.",
      "Creator und Besucher können die Tabellen nicht direkt ändern, nur über Funktionen, die die Berechtigung prüfen.",
      "Creator melden sich mit einem 6-stelligen Code oder einem einmal gültigen Link an, die wir an ihre E-Mail-Adresse senden. " +
        "Konten mit Passwort können sich auch damit anmelden; die iPhone-App nutzt einen Einmal-Link.",
      "Besucher öffnen ihre Buchung mit einem persönlichen Link oder mit Buchungsnummer und Code. Link und Code speichert unsere Datenbank nicht. " +
        "Nach wenigen falschen Codes zu einer Buchungsnummer nehmen wir von demselben Anschluss eine Zeit lang keine weiteren an.",
      "Direkt nach der Buchung steht eine Quittung in der Adresse der Seite. " +
        "Sie zeigt eine Stunde lang den Termin und die gekürzte E-Mail-Adresse (zwei Minuten lang die vollständige) und erlaubt keine Änderung.",
      "In unserem Team sehen nur bestimmte Rollen Buchungen, Namen und E-Mail-Adresse dabei gekürzt.",
      "Name, E-Mail-Adresse und Telefonnummer eines Besuchers öffnen nur Inhaber und Administratoren des Teams: mit einem frischen Code aus einer Authenticator-App, " +
        "mit einem Grund aus einer festen Liste und nur begrenzt oft. Adresse und Nachricht des Besuchers zeigt der Teambereich nie.",
    ),
    h3("Wie die Angaben geschützt sind"),
    list(
      "Den Bestätigungscode für eine Buchung speichert die Datenbank als Hash (SHA-256). " +
        "Im Klartext steht er nur in der wartenden E-Mail, bis sie gesendet ist oder nicht mehr gesendet wird.",
      "Für Grenzen und Zähler nutzen wir Prüfwerte (HMAC-SHA-256) statt der IP-Adresse und der E-Mail-Adresse. Der Prüfwert der IP-Adresse ist jeden Tag ein anderer.",
      "Die geheime Adresse eines verbundenen Kalenders liegt verschlüsselt im Tresor der Datenbank (Supabase Vault).",
      "Den E-Mail-Dienstleister und verbundene Kalender ruft unser Server nur über HTTPS auf.",
      "Der persönliche Link steht in der Adresse hinter dem Zeichen „#“. Diesen Teil sendet ein Browser nicht mit, wenn er die Seite abruft.",
      "Die Buchungsseiten laden nichts von Dritten. Eine Sicherheitsregel (Content Security Policy) lässt Skripte dort nur mit unserem eigenen Server sprechen.",
      "Buchungen und Änderungen, die eine fremde Website im Browser auslöst, lehnt der Server ab.",
      "Nach Angaben der Unternehmen in Anlage 2: Vercel und Supabase verschlüsseln gespeicherte Daten (AES-256) und die Übertragung (TLS). " +
        "Scaleway verschlüsselt den Inhalt der E-Mails, solange es ihn verarbeitet, und in Sicherungskopien.",
      "Schlägt eine Anfrage fehl, steht im Fehlerprotokoll nur, welche Funktion es war und welche Art von Fehler, nie der Name oder die Adresse eines Besuchers.",
    ),
    h3("Sparsam von Anfang an"),
    list(
      "Telefonnummer und Nachricht fragt das Formular nur ab, wenn der Creator es einschaltet, eine Adresse nur für Hausbesuche.",
      "Der abonnierte Kalender zeigt Leistung und Vornamen nur, wenn der Creator es einschaltet, und nie E-Mail-Adresse, Telefonnummer, Adresse oder Nachricht. " +
        "Das gilt nicht für die Kalenderdatei an E-Mails an den Creator: Sie enthält immer Leistung, Ort und den vollständigen Namen, bei einem Hausbesuch auch die Adresse.",
      "Der Inhalt einer E-Mail wird aus der Datenbank gelöscht, sobald sie gesendet ist.",
      "Die Fristen aus Anlage 1 setzt ein Löschlauf um, der jede Nacht von selbst startet.",
    ),
    h3("Was sich nachvollziehen lässt"),
    list(
      "Jede Buchung hat einen Verlauf: was wann geschah und ob der Besucher, der Creator, unser Team oder das System es tat.",
      "Öffnet unser Team Kontaktdaten, sucht es nach einer E-Mail-Adresse, sendet es eine E-Mail erneut oder sagt es einen Termin ab, steht das im Protokoll des Teams, " +
        "ohne Namen, Adresse oder Worte des Besuchers. Das Protokoll unseres Teams über Buchungen löschen wir nach 12 Monaten.",
    ),
    h3("Damit es zuverlässig läuft"),
    list(
      "Die Datenbank selbst verhindert, dass eine Zeit doppelt gebucht wird.",
      "E-Mails, die nicht gleich hinausgehen, versucht ein Auftrag erneut, der alle paar Minuten läuft. Ob dieser Auftrag läuft, zeigt uns eine Übersicht.",
      "Je Anschluss, E-Mail-Adresse und Creator gelten Grenzen gegen massenhafte Buchungen.",
      "Zugriffsregeln und Funktionen der Datenbank haben automatische Tests. Sie laufen gegen eine lokale Datenbank, nicht gegen die echte.",
    ),
  ],
};

/**
 * The contract for data processing (Art. 28 DSGVO) between a creator who takes bookings and Linkyo, one version of it: /avv
 * shows the newest, /avv/<version> exactly this one. The creator accepts it in the dashboard, together with the part
 * "Terminbuchung" of the AGB (booking-terms.ts, ADR 0142).
 */
export const avv = (version: AvvVersion): LegalDoc => TEXTS[version];
