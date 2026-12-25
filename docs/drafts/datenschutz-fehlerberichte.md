# Draft for the owner: failure reports in the Datenschutz

Not in the code and not on the site. It says what the code does (ADR 0128; the retention list would gain "Fehlerberichte
aus dem Dashboard: 30 Tage."). The owner releases the text ([ADR 0142](../DECISIONS/0142-owner-releases-legal-texts.md),
programme O.7e2); until it is on the site, `NEXT_PUBLIC_ERROR_REPORTS` stays unset and no report is sent.

---

## Fehlerberichte aus dem Dashboard

Stürzt im Dashboard oder im Teambereich etwas ab, sendet Ihr Browser einen kurzen Fehlerbericht an unseren eigenen
Server, damit wir den Fehler finden und beheben können. Creator-Seiten und Buchungsseiten senden keine Fehlerberichte.

Ein Fehlerbericht enthält:

- die Art des Fehlers und die technische Fehlermeldung; E-Mail-Adressen, Telefonnummern, IP-Adressen, Kennungen,
  Internetadressen und Texte in Anführungszeichen, die unser Programm darin erkennt, ersetzt es vor dem Senden und noch
  einmal vor dem Speichern durch Platzhalter;
- die Stelle in unserem Programm (Dateiname und Zeile), die Programmversion und, wenn vorhanden, die Fehlernummer;
- den Bereich des Dashboards, zum Beispiel die Einstellungen, nie die vollständige Adresse;
- die Sprache der Seite, den Namen des Browsers ohne Version und die Geräteart (Smartphone, Tablet oder Computer);
- den Zeitpunkt, zu dem der Fehler an einem Tag zum ersten und zum letzten Mal auftrat.

Ihr Konto, Ihre IP-Adresse und die vollständige Browserangabe speichern wir dabei nicht; die IP-Adresse nutzen wir nur
kurz im Arbeitsspeicher des Servers, um Missbrauch zu begrenzen. Gleiche Fehler eines Tages zählen wir zusammen. Wir
setzen dafür keine Cookies und speichern nichts auf Ihrem Gerät. Nach 30 Tagen löschen wir die Berichte.

Rechtsgrundlage ist unser berechtigtes Interesse an einem fehlerfreien Dashboard (Art. 6 Abs. 1 lit. f DSGVO). Sie
können dieser Verarbeitung jederzeit widersprechen (Art. 21 DSGVO), am einfachsten, indem Sie „Do Not Track“ oder
„Global Privacy Control“ in Ihrem Browser einschalten: Dann sendet er keine Fehlerberichte.
