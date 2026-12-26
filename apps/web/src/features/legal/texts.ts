import type { MusicStore } from "@/features/music-links/types";

import { COMPANY } from "./company";
import type { LegalOptions } from "./options";

/**
 * Linkyo's own legal texts, as German DRAFTS for the lawyer (plan v7 §1.8.4). They render in every
 * locale under a localized title, with a draft banner and, in English and Arabic, a note that contracts
 * are currently made in German. Everything in square brackets is either company data still missing
 * (always taken from `COMPANY`, the single place for it) or a review note for the lawyer (`REVIEW`).
 *
 * Statutory model texts keep the "Sie" form of the statute; the product's own voice ("du") stays in
 * the interface around them.
 */

/** Locales with legal texts of their own. The checkout takes orders only in these (plan §0.3 #6). */
export const LEGAL_TEXT_LOCALES = ["de"] as const;
export type LegalTextLocale = (typeof LEGAL_TEXT_LOCALES)[number];

/** Review notes for the lawyer: the only bracketed text that is not company data. */
export const REVIEW = {
  check: "[vom Anwalt zu prüfen]",
  transfer: "[Übermittlungsgrundlage: EU-US Data Privacy Framework / Standardvertragsklauseln – vom Anwalt zu prüfen]",
  dpa: "[vom Anwalt mit dem DPA abzugleichen]",
  provider: "[Anbieter, Sitz und Übermittlungsgrundlage laut Ticketmaster-Nutzungsbedingungen – vom Anwalt zu prüfen]",
} as const;

export type LegalBlock =
  | { kind: "h2"; text: string; id?: string }
  | { kind: "h3"; text: string }
  | { kind: "p"; text: string }
  | { kind: "list"; items: readonly string[] }
  /** Lines that belong together (an address, the model form): one under the other. */
  | { kind: "lines"; lines: readonly string[] };

export type LegalDoc = readonly LegalBlock[];

const h2 = (text: string, id?: string): LegalBlock => (id ? { kind: "h2", text, id } : { kind: "h2", text });
const h3 = (text: string): LegalBlock => ({ kind: "h3", text });
const p = (text: string): LegalBlock => ({ kind: "p", text });
const list = (...items: string[]): LegalBlock => ({ kind: "list", items });
const lines = (...rows: string[]): LegalBlock => ({ kind: "lines", lines: rows });

/** The company as the model texts ask for it: name, address and e-mail address. */
const companyLine = () => `${COMPANY.name}, ${COMPANY.address}, ${COMPANY.email}`;

/**
 * Muster-Widerrufsformular (Anlage 2 zu Art. 246a § 1 Abs. 2 Satz 1 Nr. 1 EGBGB), word for word;
 * only the line the trader fills in carries our data.
 */
export function musterWiderrufsformular(): readonly string[] {
  return [
    "(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)",
    `– An ${companyLine()}:`,
    "– Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung der folgenden Dienstleistung (*)",
    "– Bestellt am (*)/erhalten am (*)",
    "– Name des/der Verbraucher(s)",
    "– Anschrift des/der Verbraucher(s)",
    "– Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)",
    "– Datum",
    "(*) Unzutreffendes streichen.",
  ];
}

/** Impressum (§ 5 DDG), the place to report content (DSA) and the consumer dispute statement (§ 36 VSBG). */
export function impressum(): LegalDoc {
  return [
    h2("Angaben gemäß § 5 DDG"),
    lines(COMPANY.name, COMPANY.address),
    p(`Vertreten durch: ${COMPANY.representative}`),
    h2("Kontakt"),
    lines(`E-Mail: ${COMPANY.email}`, `Telefon: ${COMPANY.phone}`),
    h2("Registereintrag"),
    p(COMPANY.register),
    h2("Umsatzsteuer-Identifikationsnummer"),
    p(`Umsatzsteuer-Identifikationsnummer gemäß § 27a Umsatzsteuergesetz: ${COMPANY.vatId}`),
    h2("Inhalte melden", "melden"),
    p(
      "Auf Linkyo veröffentlichen Creator ihre eigenen Seiten. Wenn Sie einen Inhalt auf einer dieser Seiten für rechtswidrig halten, melden Sie ihn uns bitte. " +
        `Schreiben Sie an ${COMPANY.email} und nennen Sie die Adresse der Seite, den Inhalt, warum er aus Ihrer Sicht rechtswidrig ist, sowie Ihren Namen und Ihre E-Mail-Adresse.`,
    ),
    p("Wir bestätigen den Eingang Ihrer Meldung, prüfen sie sorgfältig und teilen Ihnen unsere Entscheidung mit, auch wenn wir den Inhalt sperren oder entfernen."),
    p(`Kontaktstelle für Behörden und Nutzer nach Art. 11 und 12 der Verordnung (EU) 2022/2065 (Digital Services Act): ${COMPANY.email}. Sprachen: Deutsch und Englisch. ${REVIEW.check}`),
    h2("Verbraucherstreitbeilegung"),
    p(`Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen. ${REVIEW.check}`),
  ];
}

/**
 * The counting of visits on creator pages (ADR 0081), as the code does it: what is kept, for how long,
 * on which basis. Part of the privacy statement only while the counting runs (`LINKYO_ANALYTICS`), so
 * the text never says more or less than what happens. Facts to keep in step with
 * features/analytics (beacon-script.ts, visitor.ts, server/collect.ts) and page_stats.sql.
 */
function statistik(): LegalBlock[] {
  return [
    h2("Reichweitenmessung auf Creator-Seiten", "statistik"),
    p(
      "Damit Creator sehen, wie ihre Seite genutzt wird, zählen wir Besuche und Tipps auf Links. " +
        "Das geschieht ohne Cookies und ohne etwas auf Ihrem Gerät zu speichern. " +
        "Ein kurzes Skript der Seite liest dafür nur, von welcher Internetseite Sie kamen (den Domainnamen, und ob Sie von einer anderen Stelle derselben Creator-Seite kamen), " +
        "ob die Adresse der Seite den Zusatz „?src=qr“ trägt (dann wurde sie über einen QR-Code geöffnet) und ob Ihr Browser „Do Not Track“ oder „Global Privacy Control“ meldet.",
    ),
    p("Wir zählen:"),
    list(
      "dass eine Seite geöffnet wurde und wie viele verschiedene Besucher es an einem Tag waren;",
      "welchen Link oder welche Schaltfläche in welchem Abschnitt Sie antippen;",
      "eine grobe Herkunft: Der Domainname der Seite, von der Sie kamen, wird einer Gruppe zugeordnet (zum Beispiel Instagram, Suche, QR-Code oder direkt); die vollständige Adresse speichern wir nie;",
      "das Land als Länderkürzel, das uns die Hosting-Plattform nennt;",
      "die Geräteart (Smartphone, Tablet oder Computer) aus der Browserangabe.",
    ),
    p(
      "Ihre IP-Adresse und die Browserangabe verarbeiten wir dafür nur kurz im Arbeitsspeicher des Servers und speichern sie nicht (die technisch nötige Verarbeitung durch den Hosting-Anbieter steht oben unter „Hosting“). " +
        "Aus ihnen berechnen wir mit einem zufälligen Tagesschlüssel einen Prüfwert (HMAC-SHA-256), damit eine Person an einem Tag nur einmal als Besucher zählt. " +
        "Ein Löschlauf prüft stündlich und entfernt den Tagesschlüssel und alle Prüfwerte, sobald der Tag (Zeitzone Europe/Berlin) vorbei ist. " +
        "Danach lässt sich keine Zählung einer Person mehr zuordnen. Dauerhaft bleiben nur Tageszahlen je Seite.",
    ),
    p("Wer „Do Not Track“ oder „Global Privacy Control“ eingeschaltet hat, wird nicht gezählt. Auch Roboter und Vorabrufe zählen wir nicht."),
    p("Die Zahlen einer Seite sieht der Creator in seinem Konto. Unser Team sieht nur Summen (Ansichten und Tipps), nie die Aufteilung nach Herkunft, Land oder Gerät."),
    p(
      "Rechtsgrundlage ist unser berechtigtes Interesse und das der Creator, die Nutzung ihrer Seiten zu verstehen (Art. 6 Abs. 1 lit. f DSGVO). " +
        "Sie können dieser Verarbeitung jederzeit widersprechen (Art. 21 DSGVO), am einfachsten, indem Sie „Do Not Track“ oder „Global Privacy Control“ in Ihrem Browser einschalten: " +
        `Dann senden wir nichts und zählen nichts. ${REVIEW.check}`,
    ),
  ];
}

/**
 * Tour dates from Ticketmaster (ADR 0104), as the code does it: what our server sends Ticketmaster, what it keeps and
 * for how long. Part of the privacy statement only while the feature runs (TICKETMASTER_API_KEY with real accounts).
 * Facts to keep in step with features/event-feeds (server/ticketmaster.ts asks with the search term or the artist id
 * and the key only; limits.ts FEED_SWEEP_DAYS) and 20261207100000_event_feeds.sql (event_feeds_sweep keeps shows dated
 * yesterday, UTC, so a show leaves at the latest two days after its date; a connection no page names goes after 7 days,
 * with the account at once; the call counters after 30 days). Which shows were read and when first (event_feed_seen,
 * 20261211100000_event_feed_seen.sql: show id and date, the time, whether at the connect) leave by the same date rule,
 * with the connection and with the account. Ticketmaster is a data source, not a processor.
 */
function tourdaten(): LegalBlock[] {
  return [
    h2("Tourdaten von Ticketmaster", "ticketmaster"),
    p(
      `Creator können ihre Konzert- und Tourtermine von Ticketmaster übernehmen. Dafür fragt unser Server die öffentliche Schnittstelle von Ticketmaster ${REVIEW.provider} nach dem Künstlernamen, den der Creator eingibt, und ruft danach regelmäßig die kommenden Termine dieses Künstlers ab. ` +
        "An Ticketmaster gehen dabei nur der Suchbegriff oder die Kennung des Künstlers und unser Zugangsschlüssel, keine E-Mail-Adresse, keine IP-Adresse des Creators und nichts über Besucher.",
    ),
    p(
      "Wir speichern die Verbindung (Anbieter, Kennung, Name und Ticketmaster-Seite des Künstlers) und die kommenden Termine (Name der Veranstaltung, Datum, Uhrzeit, Zeitzone, Ort, Veranstaltungsort, Land, Ticket-Link, Status der Veranstaltung). " +
        "Vergangene Termine löschen wir spätestens zwei Tage nach dem Termin. " +
        "Außerdem merken wir uns für jeden verbundenen Künstler, welche Termine wir schon abgerufen haben und wann zum ersten Mal (Kennung und Datum des Termins, Zeitpunkt des ersten Abrufs), damit der Creator neue Termine erkennt; auch das löschen wir spätestens zwei Tage nach dem Termin. " +
        "Trennt der Creator die Verbindung, löschen wir sie nach 7 Tagen; mit dem Konto sofort. " +
        "Wie oft ein Konto am Tag Ticketmaster abfragt, zählen wir ohne weitere Angaben und löschen die Zahl nach 30 Tagen.",
    ),
    p("Besucher einer Creator-Seite laden dabei nichts von Ticketmaster. Erst ein Tipp auf einen Ticket-Link führt zu Ticketmaster; dort gilt deren Datenschutzerklärung."),
    p(`Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.transfer}`),
  ];
}

/** The services of the smart music link as the Datenschutz names them. Anghami is never asked (no public search). */
const MUSIC_SERVICE_NAMES: Readonly<Record<MusicStore, string>> = {
  spotify: "Spotify",
  applemusic: "Apple (iTunes)",
  youtubemusic: "YouTube (Google)",
  deezer: "Deezer",
  tidal: "TIDAL",
  anghami: "Anghami",
};

/** "A, B und C" */
const germanList = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} und ${items.at(-1) ?? ""}`);

/**
 * Details for a pasted link (/api/link-metadata, lib/link-metadata.ts), as the code does it: the editor asks our server,
 * our server asks the platform's own public endpoint (oEmbed for YouTube, Spotify, Vimeo, SoundCloud and TikTok,
 * Apple's lookup, GitHub's API) with the link or its id only; GitHub also with our token when one is set. Answers are
 * kept a day in the Next data cache and at the CDN, an hour in the browser (route.ts: `cache-control`); the address
 * only counts toward the per-minute limit in memory (rate-limit.ts). Platform pictures are re-served by our image
 * optimizer on creator pages and in the dashboard (features/directions/shared/remote-images.ts: `remoteImageProps`).
 * Always part of the statement: every account can paste a link.
 */
function linkDetails(): LegalBlock[] {
  return [
    h2("Angaben zu eingefügten Links", "link-details"),
    p(
      "Fügen Sie im Editor den Link zu einer Plattform ein (etwa YouTube, Spotify, Vimeo, SoundCloud, TikTok, den App Store oder GitHub), fragt unser Server die öffentliche Schnittstelle dieser Plattform nach Titel, Name und Vorschaubild zu diesem Link, damit Sie sie nicht abtippen müssen. " +
        "An die Plattform gehen nur der eingefügte Link oder seine Kennung und, wo eine Plattform es verlangt, unser Zugangsschlüssel; keine E-Mail-Adresse, keine IP-Adresse und nichts über Besucher. " +
        `Ihre IP-Adresse verarbeiten wir nur kurz im Arbeitsspeicher, um Missbrauch zu begrenzen; gespeichert wird sie nicht. ${REVIEW.check}`,
    ),
    p(
      "Die Antworten halten wir bis zu einem Tag im Zwischenspeicher unseres Hosters, Ihr Browser behält sie bis zu einer Stunde; wer gefragt hat, speichern wir nicht. " +
        "Vorschaubilder der Plattformen liefern wir über unseren eigenen Server aus, auf Creator-Seiten wie im Dashboard. " +
        "Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO).",
    ),
  ];
}

/**
 * The smart music link (ADR 0123), as the code does it: what our server sends the music services while a creator
 * looks up a release, what it keeps and for how long. Part of the privacy statement only while the lookup runs
 * (`musicStoresAsked()`: real accounts, MUSIC_LOOKUP not off), naming exactly the services this build asks.
 * Facts to keep in step with features/music-links/server: the requests carry only the release (http.ts: no cookies,
 * no referrer, no forwarded address; the keyed services also our key); answers are held in this instance's memory
 * (cache.ts: 24 hours at most, searches 6 hours, "nothing found" 30 minutes); some, Apple's and Spotify's keyless
 * oEmbed, also in the Next data cache for one day (apple.ts, oembed.ts: `revalidate`), hence "manche". Nothing is written per creator; the
 * links become part of the page only when the creator adds them. The services are data sources, not processors.
 */
function musikLinks(stores: readonly MusicStore[]): LegalBlock[] {
  const names = germanList(stores.map((store) => MUSIC_SERVICE_NAMES[store]));
  return [
    h2("Musik-Links", "musik-links"),
    p(
      "Fügt ein Creator im Musik-Block den Link zu einem Song oder Album ein, sucht unser Server dieselbe Veröffentlichung bei anderen Musikdiensten, damit der Creator die passenden Links übernehmen kann. " +
        `Dafür fragt unser Server die öffentlichen Schnittstellen von ${names}. ${REVIEW.check} ` +
        "An diese Dienste gehen nur Angaben zur Veröffentlichung (der eingefügte Link oder seine Kennung, Titel, Name des Künstlers, die Codes der Veröffentlichung ISRC und UPC) und, wo ein Dienst es verlangt, unser Zugangsschlüssel; " +
        "keine E-Mail-Adresse, keine IP-Adresse des Creators und nichts über Besucher.",
    ),
    p(
      "Die Antworten der Dienste (Titel, Künstler, Art und Datum der Veröffentlichung, ihre Codes, die Links und die Adresse des Covers) halten wir bis zu 24 Stunden im Arbeitsspeicher unseres Servers, damit dieselbe Frage nicht mehrmals gestellt wird, manche zusätzlich bis zu einem Tag im Zwischenspeicher unseres Hosters. " +
        "Wer gesucht hat, speichern wir dabei nicht. Erst die Links, die der Creator auswählt, werden Teil seiner Seite; das Cover nur, wenn er es übernimmt, und wir liefern es über unseren eigenen Server aus.",
    ),
    p("Besucher einer Creator-Seite laden dabei nichts von diesen Diensten. Erst ein Tipp auf einen Musik-Link führt zum jeweiligen Dienst; dort gilt dessen Datenschutzerklärung."),
    p(`Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.transfer}`),
  ];
}

/**
 * The fan list (ADR 0122), as the code does it: the sign-up form on creator pages, the double opt-in mail, what is kept
 * and for how long. The creator is the controller, Linkyo the processor (the AGB's annex, #avv); this section says what
 * Linkyo does for them, so a visitor can read it before signing up (the creator page links here). Part of the privacy
 * statement only while the fan list runs (`fanListEnabled()`). Facts to keep in step with features/fans (limits.ts:
 * FAN_CONFIRM_DAYS, FAN_UNSUBSCRIBED_DAYS; server/subscribe.ts) and 20261212110000_fan_list.sql (the fan_subscribers
 * columns; fans_sweep deletes expired sign-ups and, 30 days after a fan left, the row without an address).
 */
function fanListe(): LegalBlock[] {
  return [
    h2("Fan-Listen auf Creator-Seiten", "fan-list"),
    p(
      "Creator können auf ihrer Seite ein Formular zeigen, über das Besucher ihre E-Mail-Adresse in die Fan-Liste des Creators eintragen, um Neuigkeiten des Creators per E-Mail zu bekommen. " +
        "Verantwortlich für eine Fan-Liste ist der Creator; sein Name steht am Formular, seine Angaben stehen im Impressum seiner Seite. " +
        `Linkyo führt die Liste in seinem Auftrag und nach seinen Weisungen (Art. 28 DSGVO). ${REVIEW.check}`,
    ),
    p(
      "Tragen Sie sich ein, speichern wir Ihre E-Mail-Adresse, den Zeitpunkt der Anmeldung, des Versands der Bestätigungs-E-Mail und der Bestätigung, über welches Formular der Seite Sie sich eingetragen haben, die Sprache der Seite " +
        "und welche Fassung des Einwilligungstexts Sie gesehen haben (Versionsangabe und Prüfwert). Für die Links in den E-Mails speichern wir nur Prüfwerte, nie die Links selbst. " +
        "Ihre IP-Adresse verarbeiten wir nur kurz im Arbeitsspeicher des Servers, um Missbrauch zu begrenzen, als Prüfwert für höchstens eine Stunde; gespeichert wird sie nicht. " +
        "Das Formular setzt kein Cookie, speichert nichts auf Ihrem Gerät und lädt nichts von Dritten.",
    ),
    p(
      "Danach schicken wir Ihnen über unseren E-Mail-Dienstleister mit Sitz in der EU eine E-Mail mit einem Bestätigungslink (Double-Opt-in). " +
        "Erst wenn Sie ihn öffnen und bestätigen, steht Ihre Adresse in der Fan-Liste, und erst dann sieht der Creator sie. " +
        "Bestätigen Sie nicht, löschen wir die Adresse, sobald der Link nach 7 Tagen abgelaufen ist.",
    ),
    p(
      "Jede E-Mail und die Bestätigungsseite tragen einen Link zum Abmelden, der ohne Anmeldung wirkt. Melden Sie sich ab, löschen wir Ihre Adresse sofort; " +
        "nur die Angabe, dass sich jemand abgemeldet hat, bleibt ohne Adresse 30 Tage, damit der Creator die Zahl sieht. " +
        "Der Creator kann einzelne Adressen jederzeit löschen; mit seinem Konto löschen wir seine ganze Liste.",
    ),
    p(
      "Ihre Adresse geben wir nicht an den KI-Anbieter und nicht in die Zählung der Besuche. Unser Team sieht nur die Zahl der Adressen einer Liste, nie die Adressen. " +
        `Rechtsgrundlage ist Ihre Einwilligung (Art. 6 Abs. 1 lit. a DSGVO), die Sie jederzeit mit Wirkung für die Zukunft widerrufen können (Art. 7 Abs. 3 DSGVO). ${REVIEW.check}`,
    ),
  ];
}

/**
 * Own domains for creator pages (ADR 0125), as the code does it: what is stored about a connected domain, the DNS
 * checks and what Vercel receives. Part of the privacy statement only while the feature runs (VERCEL_API_TOKEN and
 * VERCEL_PROJECT_ID with real accounts). Facts to keep in step with 20261212130000_custom_domains.sql (the row: domain,
 * token, status, created/verified/active/checked times, last problem, the records Vercel asks for; one per account,
 * removed by the creator or with the account) and features/custom-domains (server/check.ts reads TXT, CNAME and A
 * records; server/vercel.ts sends Vercel the domain only; the daily re-check in app/api/maintenance/custom-domains).
 * Vercel is already named as the host (processor); nothing new reaches a third party about visitors.
 */
function eigeneDomain(): LegalBlock[] {
  return [
    h2("Eigene Domain", "eigene-domain"),
    p(
      "Creator mit Linkyo Pro können ihre Seite unter einer eigenen Domain zeigen. Dafür speichern wir die Domain, einen zufälligen Prüfwert für den TXT-Eintrag, " +
        "den Stand der Einrichtung, wann die Domain eingetragen, bestätigt, freigeschaltet und zuletzt geprüft wurde, den letzten Prüffehler und die DNS-Einträge, die unser Hosting-Anbieter für die Domain verlangt.",
    ),
    p(
      "Zur Prüfung fragt unser Server das öffentliche DNS nach den Einträgen der Domain; bestätigte Domains prüfen wir einmal am Tag erneut. " +
        "Ist der Prüfwert gefunden, melden wir die Domain bei Vercel an, damit Vercel die Seite unter ihr ausliefern und ein Zertifikat für sie ausstellen kann. " +
        "Vercel erhält dabei nur die Domain, keine Angaben über den Creator oder über Besucher.",
    ),
    p(
      "Besucher erreichen unter der Domain dieselbe Creator-Seite wie unter Linkyo; es gilt, was oben zu Hosting und Creator-Seiten steht. " +
        "Die Domain selbst ist öffentlich: Sie steht in der Adresse und im DNS.",
    ),
    p(`Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.check}`),
  ];
}

/**
 * Editing a page from AI assistants over MCP (ADR 0126), as the code does it: what an assistant receives, what we keep
 * about a connection and for how long. Part of the privacy statement only while creators can connect one (LINKYO_MCP=on
 * with real accounts). Facts to keep in step with features/mcp (server/page-view.ts: get_page leaves out photos, the
 * legal notice, visibility and the media kit, and replaces e-mail addresses and phone numbers; config.ts: ACCESS_SECONDS
 * one hour, REFRESH_SECONDS 30 days; server/limits.ts: per-address counts in memory) and 20261212140000_mcp.sql
 * (mcp_purge: suggestions 30 days after their last change, ended connections after 30 days, sign-in requests and codes a
 * day after they expired, the call counters after two days; everything with the account at once). The assistant's
 * provider is the creator's own choice, not our processor.
 */
function kiAssistenten(): LegalBlock[] {
  return [
    h2("KI-Assistenten", "ki-assistenten"),
    p(
      "Mit Linkyo Pro können Sie Ihre Seite mit einem KI-Assistenten Ihrer Wahl verbinden, der eigene Connectoren nach dem Model Context Protocol (MCP) unterstützt, zum Beispiel Claude oder ChatGPT. " +
        "Die Verbindung richten Sie selbst in Ihrem Assistenten ein und erlauben sie in Ihrem Linkyo-Konto; ein Konto können Sie dabei auch erst anlegen. " +
        `Den Assistenten nutzen Sie bei seinem Anbieter; für dessen Verarbeitung gilt die Datenschutzerklärung dieses Anbieters. ${REVIEW.check}`,
    ),
    p("Fragt der Assistent danach, übermitteln wir ihm:"),
    list(
      "die Texte, Links und Blöcke Ihrer Seite und ihr Design,",
      "falls Besuche Ihrer Seite gezählt werden, die Summen Ihrer Statistik der letzten 30 Tage.",
    ),
    p(
      "E-Mail-Adressen und Telefonnummern entfernen wir vorher aus Texten und Links. Fotos, Ihr Impressum, Ihre E-Mail-Adresse und Angaben über Besucher übermitteln wir nicht; " +
        "Bilder Ihrer Seite benennen wir dem Assistenten nur mit einer Kennung. Was der Assistent vorschlägt, wird erst Teil Ihrer Seite, wenn Sie es in Ihrem Konto übernehmen.",
    ),
    p(
      "Wir speichern den Namen und die Rückkehradressen, die die App des Assistenten bei der Anmeldung selbst angibt, Ihre Erlaubnis (welche App, wann erteilt, wann zuletzt genutzt, wann getrennt), " +
        "Zugangsschlüssel nur als Prüfwert (gültig eine Stunde, zum Erneuern 30 Tage) und die Änderungsvorschläge des Assistenten, bis Sie sie übernehmen oder verwerfen. " +
        "Vorschläge löschen wir 30 Tage nach ihrer letzten Änderung, getrennte Verbindungen nach 30 Tagen, offene Anmeldeanfragen einen Tag nach ihrem Ablauf; mit dem Konto alles sofort. " +
        "Um Missbrauch abzuwehren, zählen wir Anfragen je Verbindung ohne weitere Angaben und löschen die Zähler nach zwei Tagen; Anfragen je IP-Adresse zählen wir nur kurz im Arbeitsspeicher des Servers.",
    ),
    p(`Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). Eine Verbindung können Sie jederzeit unter „Einstellungen“ › „KI-Assistenten“ trennen. ${REVIEW.check}`),
  ];
}

/**
 * Datenschutzerklärung (Art. 13 DSGVO), including creator pages, the AI provider and the paid service.
 * `statistics`: the cookie-free counting of creator-page visits runs (the server switch), so the text
 * describes it; otherwise it says that no visits are counted. `publishing`: manual publishing ships, so
 * the text names the published copy it keeps, and for how long. `tourDates`: tour dates from Ticketmaster
 * run, so the text describes them (#ticketmaster, after the creator pages) and how long they are kept. `fans`: the fan
 * list runs, so the text describes it (#fan-list, after the tour dates) and how long sign-ups are kept. `musicStores`:
 * the smart music link runs, so the text names the services it asks and what it keeps (#musik-links, after the fan list).
 * `domains`: creators can connect their own domain, so the text describes it (#eigene-domain, after the music link)
 * and how long it is kept. `assistants`: creators can connect AI assistants over MCP, so the text says what they
 * receive and what we keep (#ki-assistenten, after the AI functions).
 */
export function datenschutz(options: LegalOptions = {}): LegalDoc {
  const counting = options.statistics === true;
  const publishing = options.publishing === true;
  const tourDates = options.tourDates === true;
  const fans = options.fans === true;
  const musicStores = options.musicStores ?? [];
  const domains = options.domains === true;
  const assistants = options.assistants === true;
  return [
    h2("Verantwortlicher"),
    lines(COMPANY.name, COMPANY.address, `E-Mail: ${COMPANY.email}`),
    p("Wir verarbeiten personenbezogene Daten nur, soweit es für Linkyo nötig ist. Wir verkaufen keine Daten und setzen keine Werbe- oder Tracking-Cookies."),

    h2("Hosting"),
    p(
      "Die Website und die Creator-Seiten laufen bei der Vercel Inc. (USA) in der Region Frankfurt am Main (fra1). " +
        "Beim Aufruf verarbeitet Vercel technisch nötige Daten wie IP-Adresse, Zeitpunkt, aufgerufene Adresse und Browserangaben, um die Seiten auszuliefern und vor Missbrauch zu schützen. " +
        `Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren und stabilen Betrieb (Art. 6 Abs. 1 lit. f DSGVO). ${REVIEW.transfer}`,
    ),

    h2("Konten und Datenbank"),
    p(
      "Wenn Sie ein Konto anlegen, speichern wir Ihre E-Mail-Adresse, Ihre Seitenadresse, die Inhalte Ihrer Seite, Ihre Bilder und Ihre Einstellungen. " +
        (publishing ? `Nutzen Sie „Manuell veröffentlichen“, speichern wir zusätzlich die zuletzt veröffentlichte Fassung Ihrer Seite; Besucher sehen nur diese. ${REVIEW.check} ` : "") +
        "Die Datenbank und der Dateispeicher laufen bei der Supabase Inc. in der Region Frankfurt am Main. " +
        `Damit Sie zu einem früheren Stand Ihrer Seite zurückkehren können, behalten wir frühere Fassungen ihrer Inhalte und ihres Designs (höchstens 30, mit dem Zeitpunkt, zu dem sie gespeichert wurden); Besucher sehen sie nie. ${REVIEW.check} ` +
        "Zur Sicherheit Ihres Kontos speichern wir Anmeldungen (Zeitpunkt, IP-Adresse, ungefährer Ort, Gerät) 30 Tage. " +
        "Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO), für die Anmeldeprotokolle unser berechtigtes Interesse an der Sicherheit der Konten (Art. 6 Abs. 1 lit. f DSGVO).",
    ),
    p("Für die Anmeldung setzen wir ausschließlich technisch notwendige Cookies, die Ihre Sitzung halten. Die Sprache steckt in der Adresse, dafür gibt es kein Cookie."),

    h2("E-Mails"),
    p(
      "Anmeldecodes, Bestellbestätigungen und Eingangsbestätigungen versenden wir über einen E-Mail-Dienstleister mit Sitz in der EU. " +
        "Dabei werden Ihre E-Mail-Adresse und der Inhalt der Nachricht verarbeitet. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.",
    ),

    ...linkDetails(),

    h2("Zahlungen"),
    p(
      "Bezahlte Leistungen (Linkyo Pro und der Seitenservice) wickeln wir über Stripe ab (Stripe Payments Europe, Ltd., Dublin, Irland). " +
        "Nur auf den Bestellseiten unter /checkout lädt Ihr Browser dafür das Zahlungsformular Stripe.js von js.stripe.com. " +
        "Stripe verarbeitet dabei Zahlungsdaten, Ihre E-Mail-Adresse und Angaben zum Gerät, auch zur Betrugsvermeidung. Kartendaten erreichen unsere Server nie. " +
        "Rechtsgrundlage ist die Erfüllung des Vertrags (Art. 6 Abs. 1 lit. b DSGVO). Es gilt ergänzend die Datenschutzerklärung von Stripe.",
    ),

    h2("Creator-Seiten", "creator-pages"),
    p(
      "Creator-Seiten auf Linkyo gehören den Creatorn, die sie gestalten; für ihre Inhalte sind sie selbst verantwortlich. " +
        "Beim Besuch einer Creator-Seite setzen wir keine Cookies und laden nichts von Dritten: Bilder liefern wir über unseren eigenen Server aus. " +
        "Eingebettete Videos oder Musik von Plattformen wie YouTube oder Spotify laden erst, wenn Sie es auf der Seite erlauben; Ihre Auswahl bleibt nur auf Ihrem Gerät gespeichert. " +
        `Auf Computern kann eine Creator-Seite einen QR-Code mit ihrer eigenen Adresse zeigen; unser Server zeichnet ihn mit der Seite, er lädt nichts nach und speichert nichts auf Ihrem Gerät. ${REVIEW.check} ` +
        (counting ? "Wie wir Besuche ohne Cookies zählen, steht im nächsten Abschnitt." : "Wir zählen derzeit keine Besuche."),
    ),
    p(
      "Bietet eine Creator-Seite mehrere Sprachen an, zeigen wir unter ihrer Adresse die Sprache, die Ihr Browser als bevorzugt mitsendet (Accept-Language); " +
        "jede Sprache hat zudem eine eigene Adresse. Diese Angabe speichern wir nicht.",
    ),
    p("Rechtswidrige Inhalte auf einer Creator-Seite können Sie uns über den im Impressum beschriebenen Weg melden."),
    ...(counting ? statistik() : []),
    ...(tourDates ? tourdaten() : []),
    ...(fans ? fanListe() : []),
    ...(musicStores.length > 0 ? musikLinks(musicStores) : []),
    ...(domains ? eigeneDomain() : []),

    h2("KI-Funktionen"),
    p(
      "Auf Ihren Wunsch entwirft eine KI eine Seite für Sie oder schlägt Übersetzungen Ihrer Seitentexte vor. Dafür nutzen wir die Claude-Modelle der Anthropic, PBC (San Francisco, USA). " +
        "Anthropic verarbeitet die Daten in den USA; es handelt sich um eine Übermittlung in ein Drittland.",
    ),
    p("An Anthropic gehen:"),
    list(
      "Ihre Eingaben (der Satz über Sie, Ihre Links, die gewünschte Sprache),",
      "die Texte und Links, die wir auf den von Ihnen genannten Seiten finden,",
      "bei einer Übersetzung die Texte Ihrer Seite, die in der gewählten Sprache noch fehlen, und die beiden Sprachen (der Vorschlag wird erst gespeichert, wenn Sie ihn übernehmen),",
      "bei einer Bestellung des Seitenservice „Start“ die Links und Wünsche aus Ihrem Briefing.",
    ),
    p("Fotos senden wir nie an Anthropic; Farben aus Ihrem Profilbild berechnet Ihr Browser. E-Mail-Adressen und Telefonnummern entfernen wir vor dem Senden aus den Texten."),
    p(`Rechtsgrundlage ist die Erfüllung des Vertrags, um dessen Leistung Sie uns bitten (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.transfer}`),
    p(
      "Linkyo speichert KI-Entwürfe 7 Tage und ein Protokoll der Läufe ohne Inhalte (Zeitpunkt, Dauer, Status, Anzahl der Abschnitte) 30 Tage. " +
        "Zähler für Ihr Kontingent enthalten keine Inhalte und bleiben, solange Ihr Konto besteht.",
    ),
    p(
      "Anthropic speichert Eingaben und Ausgaben nach eigenen Angaben standardmäßig nicht. Ausnahmen: bei Modellen, die Anthropic als „covered“ führt, bis zu 30 Tage, " +
        `und Inhalte, die für eine Prüfung auf Verstöße gegen die Nutzungsrichtlinien markiert werden, bis zu 2 Jahre. ${REVIEW.dpa}`,
    ),
    ...(assistants ? kiAssistenten() : []),

    h2("Seitenservice"),
    p(
      "Wenn Sie den Seitenservice bestellen, verarbeiten wir Ihre Bestellung, Ihr Briefing (Links, Fotos, Wünsche) und den Austausch mit unserem Team. " +
        "Rechtsgrundlage ist die Erfüllung des Vertrags (Art. 6 Abs. 1 lit. b DSGVO); für Rechnungsdaten unsere gesetzlichen Aufbewahrungspflichten (Art. 6 Abs. 1 lit. c DSGVO).",
    ),

    h2("Speicherdauer"),
    list(
      "Briefing-Fotos und -Texte: 30 Tage nach Abschluss der Bestellung (Übergabe und Änderungsfrist vorbei, Erstattung oder Widerruf).",
      "Widerrufs- und Kündigungserklärungen: 3 Jahre (regelmäßige Verjährungsfrist).",
      "Bestell- und Rechnungsdaten: 10 Jahre (§ 147 Abgabenordnung).",
      "KI-Entwürfe: 7 Tage; Protokoll der KI-Läufe ohne Inhalte: 30 Tage.",
      "Anmeldeprotokolle: 30 Tage.",
      "Angaben zu eingefügten Links: bis zu einem Tag im Zwischenspeicher unseres Hosters, eine Stunde in Ihrem Browser; wer gefragt hat, speichern wir nicht.",
      "Frühere Fassungen Ihrer Seite: die letzten 30; ältere löschen wir, sobald eine neue hinzukommt, alle beim Löschen Ihres Kontos.",
      ...(counting
        ? ["Zählung der Creator-Seiten: Prüfwerte und Tagesschlüssel bis zum Ende des jeweiligen Tages (Europe/Berlin); Tageszahlen je Seite, solange das Konto besteht."]
        : []),
      ...(publishing ? ["Die veröffentlichte Fassung bei „Manuell veröffentlichen“: bis Sie die Funktion ausschalten oder Ihr Konto löschen."] : []),
      ...(tourDates
        ? [
            "Tourdaten von Ticketmaster: kommende Termine und wann wir sie zuerst abgerufen haben bis spätestens zwei Tage nach dem Termin, die Verbindung bis 7 Tage nach dem Trennen, die Zahl der Abfragen eines Kontos 30 Tage.",
          ]
        : []),
      ...(fans
        ? [
            "Fan-Listen: unbestätigte Anmeldungen bis zum Ablauf des Bestätigungslinks nach 7 Tagen; bestätigte Adressen, bis der Fan sich abmeldet, der Creator sie löscht oder sein Konto löscht; nach einer Abmeldung die Angabe ohne Adresse 30 Tage.",
          ]
        : []),
      ...(musicStores.length > 0
        ? ["Musik-Links: Antworten der Musikdienste bis zu 24 Stunden im Arbeitsspeicher unseres Servers, manche bis zu einem Tag im Zwischenspeicher unseres Hosters; wer gesucht hat, speichern wir nicht."]
        : []),
      ...(domains ? ["Eigene Domain: bis Sie sie entfernen oder Ihr Konto löschen; dann melden wir sie auch bei Vercel ab."] : []),
      ...(assistants
        ? [
            "KI-Assistenten: Vorschläge bis 30 Tage nach ihrer letzten Änderung, getrennte Verbindungen 30 Tage, Zugangsschlüssel eine Stunde (zum Erneuern 30 Tage), Anmeldeanfragen und Codes einen Tag nach ihrem Ablauf.",
          ]
        : []),
      "Alles Übrige, auch alle Bilder Ihres Kontos: bis Sie Ihr Konto löschen. Beim Löschen entfernen wir Ihre Bilder aus dem Dateispeicher.",
    ),

    h2("Ihre Rechte"),
    p(
      "Sie haben das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) " +
        "und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21). In den Einstellungen Ihres Kontos können Sie Ihre Daten exportieren und Ihr Konto löschen. " +
        `Für alles andere schreiben Sie an ${COMPANY.email}.`,
    ),
    p("Sie können sich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO)."),
  ];
}

/**
 * Allgemeine Geschäftsbedingungen: accounts, Pro, the page service, AI output, and the annex on processing for the fan
 * list (#avv, in every build). `publishing`: manual publishing ships,
 * so the "Übernahme" says that visitors see an applied proposal only once it is published. § 3's paragraph on dates
 * from connected services (ADR 0104) stands in every build, whatever `tourDates` says: contract terms are mailed with
 * every order and must not change for existing customers the day the Ticketmaster key is set. For the same reason
 * § 4's item on an own domain (ADR 0125) stands in every build, whatever `domains` says, worded for when Pro offers it.
 */
export function agb(options: LegalOptions = {}): LegalDoc {
  const publishing = options.publishing === true;
  return [
    h2("§ 1 Geltungsbereich"),
    p(
      `Diese Bedingungen gelten für alle Verträge zwischen ${COMPANY.name} („Linkyo“, „wir“) und Ihnen über die Nutzung von Linkyo, über Linkyo Pro und über den Seitenservice. ` +
        "Vertragssprache ist Deutsch. Abweichende Bedingungen gelten nur, wenn wir ihnen ausdrücklich zustimmen.",
    ),

    h2("§ 2 Konto"),
    p(
      "Für Linkyo brauchen Sie ein Konto. Sie melden sich mit Ihrer E-Mail-Adresse und einem Code an, den wir Ihnen schicken. " +
        "Sie halten Ihre Angaben aktuell und geben Ihren Zugang nicht weiter. Für die Inhalte Ihrer Seite sind Sie selbst verantwortlich, auch für ein eigenes Impressum, wenn Sie geschäftsmäßig auftreten.",
    ),
    p("Wir dürfen Inhalte sperren, die gegen Gesetze oder Rechte Dritter verstoßen, und Konten sperren, die wiederholt dagegen verstoßen. Wir informieren Sie darüber mit Begründung."),

    h2("§ 3 Linkyo Free"),
    p("Die Grundfunktionen von Linkyo sind kostenlos. Ein KI-Entwurf ist im kostenlosen Konto einmal enthalten."),
    p(
      "Übernimmt Linkyo Termine aus verbundenen Diensten (etwa Ticketmaster), zeigen wir sie so, wie der Dienst sie liefert. " +
        `Für ihre Richtigkeit und Vollständigkeit und für die Verfügbarkeit der Verbindung stehen wir, soweit gesetzlich zulässig, nicht ein. ${REVIEW.check}`,
    ),

    h2("§ 4 Linkyo Pro"),
    list(
      "Linkyo Pro kostet 8 € pro Monat inklusive Umsatzsteuer und enthält bis zu 5 KI-Entwürfe pro Kalendermonat (Zeitzone Europe/Berlin).",
      `Mit Linkyo Pro können Sie den Hinweis „Mit Linkyo gemacht“ am Ende Ihrer Seite ausblenden. Impressum, Datenschutzhinweis und „Melden“ bleiben immer auf Ihrer Seite. Endet Pro, zeigt Ihre Seite den Hinweis wieder. ${REVIEW.check}`,
      "Bietet Linkyo Pro eine eigene Domain an, bleibt die Domain Ihre: Sie besitzen sie bei Ihrem Anbieter und richten die nötigen DNS-Einträge dort selbst ein. " +
        "Endet Pro, leiten wir Besucher der Domain auf Ihre Linkyo-Adresse weiter, bis Sie die Domain entfernen. " +
        `Für die Einträge und die Erreichbarkeit der Domain bei Ihrem Anbieter stehen wir, soweit gesetzlich zulässig, nicht ein. ${REVIEW.check}`,
      "Bietet Linkyo Pro an, KI-Assistenten anderer Anbieter mit Ihrer Seite zu verbinden, können diese die Seite lesen und Änderungen vorschlagen; veröffentlicht wird nur, was Sie übernehmen. " +
        "Den Assistenten nutzen Sie nach den Bedingungen seines Anbieters. Prüfen Sie Vorschläge, bevor Sie sie übernehmen: Für den Inhalt Ihrer Seite bleiben Sie verantwortlich. " +
        `Endet Pro, ruhen die Verbindungen, bis Ihr Konto wieder Pro hat oder Sie sie trennen. ${REVIEW.check}`,
      "Der Vertrag läuft einen Monat und verlängert sich jeweils um einen weiteren Monat, wenn Sie nicht kündigen.",
      "Sie können jederzeit kündigen, auch über die Schaltfläche „Verträge hier kündigen“. Die Kündigung wirkt zum Ende des bezahlten Monats.",
      "Das Recht zur außerordentlichen Kündigung aus wichtigem Grund bleibt unberührt.",
    ),

    h2("§ 5 Seitenservice"),
    p("Beim Seitenservice gestalten wir Ihre Linkyo-Seite nach Ihrem Briefing. Es gibt zwei Pakete:"),
    list(
      "Start (24,99 € einmalig inklusive Umsatzsteuer): Unsere KI entwirft, ein Mensch aus unserem Team prüft und verfeinert. Eine fertige Seite mit Ihren Links, Fotos und Farben sowie Texten für Überschrift und Bio. 1 Änderungsrunde.",
      "Premium (79,99 € einmalig inklusive Umsatzsteuer): Ein Mensch aus unserem Team gestaltet Ihre Seite, mit Abschnitten für Musik, Videos, Shop oder Termine, und ein Marketing-Paket: Bio-Texte für Instagram und TikTok, 3 Story-Bilder im Design Ihrer Seite und ein Posting-Plan für 4 Wochen. 3 Änderungsrunden.",
    ),
    h3("Lieferung"),
    p(
      "Bestellen Sie an einem Arbeitstag (Mo–Fr, außer bundesweite Feiertage) bis 12:00 Uhr und ist Ihr Briefing vollständig, liefern wir am nächsten Arbeitstag bis 18:00 Uhr (deutsche Zeit). " +
        "Sonst verschiebt sich der Termin um einen Arbeitstag; ist ein Tag ausgebucht, auf den nächsten freien Arbeitstag. Den genauen Termin nennen wir Ihnen vor der Bestellung und in der Bestellbestätigung. " +
        "Kommt Ihr Briefing rechtzeitig, bleibt es bei diesem Termin.",
    ),
    p("Ohne Ihren ausdrücklichen Wunsch beginnen wir erst nach Ablauf der Widerrufsfrist von 14 Tagen; der Liefertermin verschiebt sich entsprechend."),
    h3("Änderungsrunden"),
    p(
      "Änderungsrunden können Sie innerhalb von 14 Tagen nach der Übergabe anfragen. Eine Runde ist eine Nachricht mit allen Wünschen zu Texten, Reihenfolge, Farben und Fotos aus Ihrem Upload. " +
        "Wir liefern jede Runde innerhalb von 2 Arbeitstagen (Mo–Fr). Ein komplett neues Konzept ist keine Änderungsrunde.",
    ),
    h3("Übernahme"),
    p(
      "Wir ändern Ihre veröffentlichte Seite nie selbst. Unser Vorschlag erscheint in Ihrem Konto; erst wenn Sie ihn übernehmen, wird er Ihre Seite." +
        (publishing ? ` Haben Sie „Manuell veröffentlichen“ eingeschaltet, sehen Besucher ihn erst, nachdem Sie veröffentlicht haben. ${REVIEW.check}` : ""),
    ),
    h3("Geld zurück"),
    p(
      `Gefällt Ihnen die Seite nicht, schreiben Sie uns innerhalb von 14 Tagen nach der Übergabe an ${COMPANY.email}, ohne Begründung. Wir erstatten den vollen Preis innerhalb von 14 Tagen auf Ihr ursprüngliches Zahlungsmittel. ` +
        "Die Seite bleibt bestehen. Dieses freiwillige Versprechen gilt einmal pro Konto.",
    ),
    p("Ihre gesetzlichen Rechte, insbesondere Widerruf und Gewährleistung, bleiben unberührt."),

    h2("§ 6 Zahlung"),
    p("Die Preise sind Endpreise inklusive Umsatzsteuer. Sie zahlen bei der Bestellung über unseren Zahlungsdienstleister Stripe mit den dort angebotenen Zahlungsarten. Linkyo Pro wird monatlich im Voraus berechnet."),

    h2("§ 7 Widerrufsrecht"),
    p("Als Verbraucher haben Sie ein Widerrufsrecht. Die Einzelheiten stehen in der Widerrufsbelehrung. Sie können online über die Schaltfläche „Vertrag widerrufen“ widerrufen."),

    h2("§ 8 KI-Entwürfe"),
    p(
      "KI-Entwürfe sind Vorschläge. Sie prüfen einen Entwurf, bevor Sie ihn übernehmen, und entscheiden selbst, was auf Ihrer Seite steht. " +
        "Wir sagen nicht zu, dass ein Entwurf fehlerfrei ist oder bestimmte Ergebnisse wie Reichweite oder Verkäufe bringt.",
    ),

    h2("§ 9 Haftung"),
    p(
      "Wir haften unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit und nach dem Produkthaftungsgesetz. " +
        "Bei leichter Fahrlässigkeit haften wir nur für die Verletzung wesentlicher Vertragspflichten und begrenzt auf den vorhersehbaren, vertragstypischen Schaden. " +
        REVIEW.check,
    ),

    h2("§ 10 Schlussbestimmungen"),
    p(`Es gilt deutsches Recht. Zwingende Verbraucherschutzvorschriften des Staates, in dem Sie Ihren gewöhnlichen Aufenthalt haben, bleiben unberührt. ${REVIEW.check}`),

    ...auftragsverarbeitung(),
  ];
}

/**
 * The AGB's annex on processing for the fan list (ADR 0122, Art. 28 DSGVO): the creator is the controller of their fan
 * list, Linkyo the processor. In every build, like § 3's paragraph on connected services: contract terms are mailed with
 * every order and must not change for existing customers the day the fan list is switched on. A draft for the lawyer;
 * the facts (what is stored, the EU mail provider, the deletion times) follow features/fans and its migration.
 */
function auftragsverarbeitung(): LegalBlock[] {
  return [
    h2("Anlage: Auftragsverarbeitung für die Fan-Liste (Art. 28 DSGVO)", "avv"),
    p(
      "Diese Anlage gilt, soweit Sie auf Ihrer Seite ein Formular für Ihre Fan-Liste zeigen. Für die Fan-Liste sind Sie Verantwortlicher im Sinne der DSGVO, wir verarbeiten die Daten Ihrer Fans in Ihrem Auftrag. " +
        REVIEW.check,
    ),
    list(
      "Gegenstand und Dauer: Wir nehmen Anmeldungen über das Formular entgegen, schicken die Bestätigungs-E-Mail (Double-Opt-in), speichern die Liste und stellen sie Ihnen zur Ansicht, zum Löschen und zum Export bereit, solange Ihr Konto besteht.",
      "Art der Daten und betroffene Personen: E-Mail-Adressen der Besucher, die sich eintragen, mit Zeitpunkt der Anmeldung, des Versands und der Bestätigung, dem Formular, der Sprache der Seite und der Fassung des Einwilligungstexts.",
      "Weisungen: Wir verarbeiten die Daten nur, um die Fan-Liste wie in Linkyo beschrieben zu führen, und nach Ihren Weisungen; Ihre Einstellungen und Aktionen in Linkyo sind Ihre Weisungen. Wir nutzen die Daten nicht für eigene Zwecke, nicht für Werbung und geben sie nicht an den KI-Anbieter.",
      "Vertraulichkeit und Sicherheit: Wer bei uns Zugriff hat, ist zur Vertraulichkeit verpflichtet. Wir übertragen die Daten nur verschlüsselt und speichern sie in der EU (Region Frankfurt am Main); unser Team sieht nur die Zahl der Adressen einer Liste.",
      `Unterauftragsverarbeiter: die Supabase Inc. (Datenbank, Region Frankfurt am Main), die Vercel Inc. (Hosting, Region Frankfurt am Main) und unser E-Mail-Dienstleister mit Sitz in der EU. Über einen Wechsel informieren wir Sie vorab; Sie können widersprechen. ${REVIEW.transfer}`,
      "Unterstützung: Wir helfen Ihnen bei Anfragen Ihrer Fans (Auskunft, Löschung, Widerruf), bei Meldungen von Datenschutzverletzungen und Nachweisen; jede E-Mail trägt einen Link zum Abmelden, der sofort wirkt.",
      "Löschung: Unbestätigte Anmeldungen löschen wir nach 7 Tagen, Adressen nach einer Abmeldung sofort, die ganze Liste mit Ihrem Konto. Vorher können Sie sie jederzeit exportieren.",
      "Kontrollen: Wir stellen Ihnen die Informationen zur Verfügung, die Sie für den Nachweis der Pflichten aus Art. 28 DSGVO brauchen.",
    ),
  ];
}

/**
 * Widerrufsbelehrung for services (Muster nach Anlage 1 zu Art. 246a § 1 Abs. 2 Satz 2 EGBGB in the
 * "Sie" form), with the online withdrawal function, the amount owed for services begun early and the
 * model withdrawal form. `site` is the website's origin (the withdrawal function lives there).
 */
export function widerrufsbelehrung(site: string): LegalDoc {
  return [
    h2("Widerrufsrecht"),
    p("Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen."),
    p("Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag des Vertragsabschlusses."),
    p(
      `Um Ihr Widerrufsrecht auszuüben, müssen Sie uns (${COMPANY.name}, ${COMPANY.address}, Telefon: ${COMPANY.phone}, E-Mail: ${COMPANY.email}) mittels einer eindeutigen Erklärung ` +
        "(z. B. ein mit der Post versandter Brief oder E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. " +
        "Sie können dafür das beigefügte Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist.",
    ),
    p(
      `Sie können Ihr Widerrufsrecht auch online über die Schaltfläche „Vertrag widerrufen“ unter ${site}/de/widerruf ausüben. ` +
        `Wenn Sie diese Online-Funktion nutzen, übermitteln wir Ihnen unverzüglich per E-Mail eine Eingangsbestätigung mit dem Inhalt Ihres Widerrufs sowie Datum und Uhrzeit seines Eingangs. ${REVIEW.check}`,
    ),
    p("Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden."),
    h2("Folgen des Widerrufs"),
    p(
      "Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, " +
        "die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen " +
        "ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, " +
        "das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.",
    ),
    p(
      "Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen sollen, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, " +
        "zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht.",
    ),
    h2("Besondere Hinweise"),
    p(
      "Ihr Widerrufsrecht erlischt bei einem Vertrag über die Erbringung von Dienstleistungen, wenn wir die Dienstleistung vollständig erbracht haben und mit der Ausführung erst begonnen haben, " +
        "nachdem Sie dazu Ihre ausdrückliche Zustimmung gegeben und gleichzeitig Ihre Kenntnis davon bestätigt haben, dass Sie Ihr Widerrufsrecht bei vollständiger Vertragserfüllung durch uns verlieren. " +
        REVIEW.check,
    ),
    h2("Muster-Widerrufsformular", "formular"),
    lines(...musterWiderrufsformular()),
  ];
}

/** Every bracketed placeholder a text may contain: missing company data or a review note. */
export const ALLOWED_PLACEHOLDERS: readonly string[] = [...Object.values(COMPANY), ...Object.values(REVIEW)];
