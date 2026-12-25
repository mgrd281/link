import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { feedShowSchema } from "@linkyo/blocks";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contractTexts } from "@/features/email/templates/order-confirmation";
import { emailTranslator } from "@/features/email/templates/render";
import type * as McpConfig from "@/features/mcp/config";
import type { MusicStore } from "@/features/music-links/types";
import { manualPublishingEnabled } from "@/lib/flags";
import de from "@/messages/de.json";

import { COMPANY } from "./company";
import { legalOptions } from "./options";
import { agb, ALLOWED_PLACEHOLDERS, datenschutz, impressum, LEGAL_TEXT_LOCALES, musterWiderrufsformular, REVIEW, widerrufsbelehrung, type LegalDoc } from "./texts";

/** Tour dates' switch (ADR 0104), set per test: `eventFeedsEnabled()` reads the key and real accounts. */
const feeds = vi.hoisted(() => ({ on: false }));
vi.mock("@/features/event-feeds/server/config", () => ({ eventFeedsEnabled: () => feeds.on }));
/** The fan list's switch (ADR 0122), set per test: `fanListEnabled()` reads LINKYO_FANS, the mail transport and real accounts. */
const fans = vi.hoisted(() => ({ on: false }));
vi.mock("@/features/fans/server/config", () => ({ fanListEnabled: () => fans.on }));
/** The smart music link's services (ADR 0123), set per test: `musicStoresAsked()` reads the switch, keys and accounts. */
const music = vi.hoisted(() => ({ stores: [] as MusicStore[] }));
vi.mock("@/features/music-links/server/config", () => ({ musicStoresAsked: () => music.stores }));

/** The columns of public.fan_subscribers, from the newest migration that creates the table (file name order). */
function fanColumns(): string[] {
  const dir = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
  const sql = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => readFileSync(path.join(dir, file), "utf8"))
    .filter((text) => /^create table public\.fan_subscribers \(/m.test(text))
    .at(-1);
  const body = sql?.split(/^create table public\.fan_subscribers \(\n/m)[1]?.split(/^\);/m)[0] ?? "";
  return body
    .split("\n")
    .map((line) => /^ {2}([a-z_]+) (?:uuid|text|timestamptz|integer|boolean)\b/.exec(line)?.[1])
    .filter((column): column is string => column !== undefined);
}
/** Own domains' switch (ADR 0125), set per test: `domainsEnabled()` reads the Vercel token and real accounts. */
const domains = vi.hoisted(() => ({ on: false }));
vi.mock("@/features/custom-domains/server/config", () => ({ domainsEnabled: () => domains.on }));
/** AI assistants' switch (ADR 0126), set per test: `mcpAvailable()` reads LINKYO_MCP and real accounts. */
const assistants = vi.hoisted(() => ({ on: false }));
vi.mock("@/features/mcp/config", async (importOriginal) => ({ ...(await importOriginal<typeof McpConfig>()), mcpAvailable: () => assistants.on }));

/** Anlage 2 zu Art. 246a § 1 Abs. 2 Satz 1 Nr. 1 EGBGB, as quoted in the legal report (r3 §4.5). */
const MUSTER_VERBATIM = [
  "(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)",
  "– An [hier ist der Name, die Anschrift und die E-Mail-Adresse des Unternehmers durch den Unternehmer einzufügen]:",
  "– Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung der folgenden Dienstleistung (*)",
  "– Bestellt am (*)/erhalten am (*)",
  "– Name des/der Verbraucher(s)",
  "– Anschrift des/der Verbraucher(s)",
  "– Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)",
  "– Datum",
  "(*) Unzutreffendes streichen.",
];
const TRADER_SLOT = "[hier ist der Name, die Anschrift und die E-Mail-Adresse des Unternehmers durch den Unternehmer einzufügen]";

const SITE = "https://example.test";
const DOCS: Record<string, LegalDoc> = { impressum: impressum(), datenschutz: datenschutz(), agb: agb(), widerrufsbelehrung: widerrufsbelehrung(SITE) };

const textOf = (doc: LegalDoc): string =>
  doc
    .map((block) => {
      switch (block.kind) {
        case "list":
          return block.items.join("\n");
        case "lines":
          return block.lines.join("\n");
        default:
          return block.text;
      }
    })
    .join("\n");

describe("legal texts (drafts)", () => {
  it("has German texts only, for now", () => {
    expect(LEGAL_TEXT_LOCALES).toEqual(["de"]);
  });

  it("quotes the Muster-Widerrufsformular word for word, with our data in the trader's slot", () => {
    const filled = MUSTER_VERBATIM.map((line) => line.replace(TRADER_SLOT, `${COMPANY.name}, ${COMPANY.address}, ${COMPANY.email}`));
    expect(musterWiderrufsformular()).toEqual(filled);
    const form = widerrufsbelehrung(SITE).find((block) => block.kind === "lines" && block.lines[0]?.startsWith("(Wenn Sie den Vertrag"));
    expect(form?.kind === "lines" ? form.lines : []).toEqual(filled);
  });

  it("takes every bracketed placeholder from COMPANY (or is a review note)", () => {
    for (const [name, doc] of Object.entries(DOCS)) {
      const brackets = textOf(doc).match(/\[[^\]]*\]/g) ?? [];
      for (const bracket of brackets) expect(ALLOWED_PLACEHOLDERS, `${name}: ${bracket}`).toContain(bracket);
    }
    // Company data appears in the texts only through COMPANY.
    expect(textOf(DOCS.impressum ?? [])).toContain(COMPANY.name);
    expect(textOf(DOCS.impressum ?? [])).toContain(COMPANY.vatId);
  });

  it("names Anthropic's retention, the legal basis, the transfer and the service retention periods", () => {
    const privacy = textOf(DOCS.datenschutz ?? []);
    expect(privacy).toContain("Anthropic");
    expect(privacy).toContain("bis zu 30 Tage");
    expect(privacy).toContain("bis zu 2 Jahre");
    expect(privacy).toContain("Art. 6 Abs. 1 lit. b DSGVO");
    expect(privacy).toContain("[Übermittlungsgrundlage: EU-US Data Privacy Framework / Standardvertragsklauseln – vom Anwalt zu prüfen]");
    expect(privacy).toContain("[vom Anwalt mit dem DPA abzugleichen]");
    expect(privacy).toContain("Fotos senden wir nie");
    expect(privacy).toContain("30 Tage nach Abschluss der Bestellung");
    expect(privacy).toContain("3 Jahre");
    expect(privacy).toContain("10 Jahre (§ 147 Abgabenordnung)");
    expect(privacy).toContain("js.stripe.com");
  });

  it("has the anchors the creator pages link to", () => {
    expect(DOCS.impressum?.some((block) => block.kind === "h2" && block.id === "melden")).toBe(true);
    expect(DOCS.datenschutz?.some((block) => block.kind === "h2" && block.id === "creator-pages")).toBe(true);
  });

  it("always says what a pasted link's details send to the platform and keep (lib/link-metadata.ts)", () => {
    const doc = datenschutz();
    expect(doc.some((block) => block.kind === "h2" && block.id === "link-details")).toBe(true);
    const text = textOf(doc);
    for (const platform of ["YouTube", "Spotify", "Vimeo", "SoundCloud", "TikTok", "App Store", "GitHub"]) expect(text).toContain(platform);
    expect(text).toContain("bis zu einem Tag im Zwischenspeicher unseres Hosters");
    expect(text).toContain("auf Creator-Seiten wie im Dashboard");
  });

  it("says no visits are counted while the counting is off, and describes it fully while it runs", () => {
    const off = textOf(datenschutz());
    expect(off).toContain("Wir zählen derzeit keine Besuche.");
    expect(off).not.toContain("Reichweitenmessung");
    expect(datenschutz().some((block) => block.kind === "h2" && block.id === "statistik")).toBe(false);

    const doc = datenschutz({ statistics: true });
    const on = textOf(doc);
    expect(on).not.toContain("Wir zählen derzeit keine Besuche.");
    for (const needle of [
      "Reichweitenmessung auf Creator-Seiten",
      "ohne Cookies",
      "ohne etwas auf Ihrem Gerät zu speichern",
      "Do Not Track",
      "Global Privacy Control",
      "HMAC-SHA-256",
      "Tagesschlüssel",
      "Europe/Berlin",
      "Art. 6 Abs. 1 lit. f DSGVO",
      "Art. 21 DSGVO",
      "Zählung der Creator-Seiten: Prüfwerte und Tagesschlüssel bis zum Ende des jeweiligen Tages",
    ]) {
      expect(on, needle).toContain(needle);
    }
    expect(doc.some((block) => block.kind === "h2" && block.id === "statistik")).toBe(true);
    // It never promises what the code does not do: no "anonym" for hashed values, no claim of no processing at all.
    expect(on).not.toMatch(/anonym|keinerlei|gar keine/i);
    // Brackets in the counting text are review notes or company data only.
    for (const bracket of on.match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
  });

  it("names both reads of the counting script and the QR code a creator page shows on computers (ADR 0101)", () => {
    const blocks = datenschutz({ statistics: true });
    const start = blocks.findIndex((block) => block.kind === "h2" && block.id === "statistik");
    const end = blocks.findIndex((block, index) => index > start && block.kind === "h2");
    const statistik = textOf(blocks.slice(start, end));
    // The beacon reads the ?src=qr marker and whether the visitor came from elsewhere on the same page
    // (features/analytics/beacon-script.ts): the text names both, and the group a scan falls into.
    for (const needle of ["„?src=qr“", "QR-Code", "derselben Creator-Seite", "(zum Beispiel Instagram, Suche, QR-Code oder direkt)"]) {
      expect(statistik, needle).toContain(needle);
    }
    expect(statistik).toContain(REVIEW.check);

    // The box itself is drawn by the server, whether pages are counted or not, so the Creator-Seiten paragraph
    // names it in both texts, marked for the lawyer.
    const sentence = "Auf Computern kann eine Creator-Seite einen QR-Code mit ihrer eigenen Adresse zeigen; unser Server zeichnet ihn mit der Seite, er lädt nichts nach und speichert nichts auf Ihrem Gerät.";
    for (const statistics of [false, true]) {
      const creatorPages = datenschutz({ statistics }).find((block) => block.kind === "p" && block.text.startsWith("Creator-Seiten auf Linkyo"));
      const text = creatorPages?.kind === "p" ? creatorPages.text : "";
      expect(text, String(statistics)).toContain(`${sentence} ${REVIEW.check}`);
    }
    // While nothing is counted, nothing says a scan is counted.
    expect(textOf(datenschutz())).not.toContain("?src=qr");
  });

  it("says Arbeitstag, never Werktag, and keeps the money-back promise to once per account", () => {
    for (const doc of Object.values(DOCS)) expect(textOf(doc)).not.toMatch(/werktag/i);
    expect(textOf(DOCS.agb ?? [])).toContain("Arbeitstag (Mo–Fr, außer bundesweite Feiertage)");
    expect(textOf(DOCS.agb ?? [])).toContain("einmal pro Konto");
  });

  it("puts the online withdrawal function and the early-start amount in the Widerrufsbelehrung", () => {
    const policy = textOf(DOCS.widerrufsbelehrung ?? []);
    expect(policy).toContain("Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen.");
    expect(policy).toContain("ab dem Tag des Vertragsabschlusses");
    expect(policy).toContain(`${SITE}/de/widerruf`);
    expect(policy).toContain("Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen sollen");
  });

  it("states the § 36 VSBG position as a draft", () => {
    expect(textOf(DOCS.impressum ?? [])).toContain("Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.");
  });
});

describe("legal options (one type for every switch, PLAN I-12)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    feeds.on = false;
    fans.on = false;
    music.stores = [];
    domains.on = false;
    assistants.on = false;
  });

  it("follow the build's switches: the counting only with LINKYO_ANALYTICS=on, manual publishing with its build flag, tour dates with eventFeedsEnabled(), the fan list with fanListEnabled(), the music services with musicStoresAsked(), own domains with domainsEnabled(), AI assistants with mcpAvailable()", () => {
    const off = { fans: false, musicStores: [], domains: false, assistants: false };
    vi.stubEnv("LINKYO_ANALYTICS", undefined);
    expect(legalOptions()).toEqual({ statistics: false, publishing: manualPublishingEnabled, tourDates: false, ...off });
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: false, ...off });
    feeds.on = true;
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, ...off });
    fans.on = true;
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, ...off, fans: true });
    music.stores = ["deezer", "applemusic"];
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, ...off, fans: true, musicStores: ["deezer", "applemusic"] });
    domains.on = true;
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, ...off, fans: true, musicStores: ["deezer", "applemusic"], domains: true });
    assistants.on = true;
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, fans: true, musicStores: ["deezer", "applemusic"], domains: true, assistants: true });
  });

  it("render the Datenschutz and the AGB as before: no options is every switch off", () => {
    expect(datenschutz({ statistics: false, publishing: false, tourDates: false, fans: false, musicStores: [], domains: false, assistants: false })).toEqual(datenschutz());
    expect(agb({ publishing: false, tourDates: false, fans: false, musicStores: [], domains: false, assistants: false })).toEqual(agb());
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(datenschutz(legalOptions())).toEqual(datenschutz({ statistics: true, publishing: manualPublishingEnabled }));
    feeds.on = true;
    expect(datenschutz(legalOptions())).toEqual(datenschutz({ statistics: true, publishing: manualPublishingEnabled, tourDates: true }));
    fans.on = true;
    expect(datenschutz(legalOptions())).toEqual(datenschutz({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, fans: true }));
  });

  it("name the published copy, its retention and when visitors see a proposal only while manual publishing ships (ADR 0098)", () => {
    const passages = [
      "Nutzen Sie „Manuell veröffentlichen“, speichern wir zusätzlich die zuletzt veröffentlichte Fassung Ihrer Seite; Besucher sehen nur diese.",
      "Die veröffentlichte Fassung bei „Manuell veröffentlichen“: bis Sie die Funktion ausschalten oder Ihr Konto löschen.",
      "Haben Sie „Manuell veröffentlichen“ eingeschaltet, sehen Besucher ihn erst, nachdem Sie veröffentlicht haben.",
    ];
    const on = `${textOf(datenschutz({ publishing: true }))}\n${textOf(agb({ publishing: true }))}`;
    const off = `${textOf(datenschutz())}\n${textOf(agb())}`;
    for (const passage of passages) {
      expect(on, passage).toContain(passage);
      expect(off, passage).not.toContain(passage);
    }
    expect(off).not.toContain("Manuell veröffentlichen");
    // The Datenschutz names the copy right after what an account stores; the retention comes before "Alles Übrige".
    expect(textOf(datenschutz({ publishing: true }))).toContain(`Ihre Bilder und Ihre Einstellungen. ${passages[0] ?? ""} ${REVIEW.check} Die Datenbank`);
    const retention = datenschutz({ publishing: true }).find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    const items = retention?.kind === "list" ? retention.items : [];
    expect(items.at(-2)).toBe(passages[1]);
    // The AGB keep the sentence before it, and the new one is marked for the lawyer.
    expect(textOf(agb({ publishing: true }))).toContain(`erst wenn Sie ihn übernehmen, wird er Ihre Seite. ${passages[2] ?? ""} ${REVIEW.check}`);
    // Only review notes and company data in brackets; the rest of each document unchanged.
    for (const bracket of on.match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
    expect(datenschutz({ publishing: true }).length).toBe(datenschutz().length);
    expect(agb({ publishing: true }).length).toBe(agb().length);
  });

  it("name the earlier versions of a page and how long they are kept, in every build (ADR 0120)", () => {
    for (const options of [undefined, { publishing: true }, { publishing: true, tourDates: true, statistics: true }]) {
      const privacy = textOf(datenschutz(options));
      expect(privacy).toContain(`behalten wir frühere Fassungen ihrer Inhalte und ihres Designs (höchstens 30, mit dem Zeitpunkt, zu dem sie gespeichert wurden); Besucher sehen sie nie. ${REVIEW.check}`);
      expect(privacy).toContain("Frühere Fassungen Ihrer Seite: die letzten 30; ältere löschen wir, sobald eine neue hinzukommt, alle beim Löschen Ihres Kontos.");
    }
  });

  it("say in the AGB's § 4 what Pro adds to the page, and that the privacy links stay (ADR 0121)", () => {
    const terms = textOf(agb());
    expect(terms).toContain("Mit Linkyo Pro können Sie den Hinweis „Mit Linkyo gemacht“ am Ende Ihrer Seite ausblenden.");
    expect(terms).toContain("Impressum, Datenschutzhinweis und „Melden“ bleiben immer auf Ihrer Seite.");
  });

  it("name every part of a stored show in the tour dates' Datenschutz (ADR 0104)", () => {
    // Each field a provider's show is stored with (public.event_feeds.items), as the notice names it. Not named: the
    // provider's own key of the show, and `status`, which is "on sale" for every stored show; the provider's own word
    // ("offsale", "rescheduled": ADR 0104, follow-up "An offsale state") is the show's status.
    const words: Record<string, string> = {
      name: "Name der Veranstaltung",
      date: "Datum",
      time: "Uhrzeit",
      timezone: "Zeitzone",
      city: "Ort",
      venue: "Veranstaltungsort",
      country: "Land",
      url: "Ticket-Link",
      providerStatus: "Status der Veranstaltung",
    };
    const unnamed = ["id", "status"];
    expect(Object.keys(feedShowSchema.shape).filter((field) => !unnamed.includes(field)).sort()).toEqual(Object.keys(words).sort());
    const listed = /die kommenden Termine \(([^)]*)\)/.exec(textOf(datenschutz({ tourDates: true })))?.[1]?.split(", ") ?? [];
    expect([...listed].sort()).toEqual(Object.values(words).sort());
  });

  it("describe tour dates from Ticketmaster in the Datenschutz only while they run (ADR 0104)", () => {
    const section = "Tourdaten von Ticketmaster";
    const retention =
      "Tourdaten von Ticketmaster: kommende Termine und wann wir sie zuerst abgerufen haben bis spätestens zwei Tage nach dem Termin, die Verbindung bis 7 Tage nach dem Trennen, die Zahl der Abfragen eines Kontos 30 Tage.";
    const anchor = (doc: LegalDoc) => doc.findIndex((block) => block.kind === "h2" && block.id === "ticketmaster");
    for (const options of [{}, { statistics: true, publishing: true }, { tourDates: false }]) {
      const off = datenschutz(options);
      expect(anchor(off), JSON.stringify(options)).toBe(-1);
      expect(textOf(off), JSON.stringify(options)).not.toContain("Ticketmaster");
      expect(textOf(off)).not.toContain(REVIEW.provider);
    }

    const doc = datenschutz({ tourDates: true });
    const on = textOf(doc);
    expect(doc[anchor(doc)]).toEqual({ kind: "h2", text: section, id: "ticketmaster" });
    for (const needle of [
      `die öffentliche Schnittstelle von Ticketmaster ${REVIEW.provider} nach dem Künstlernamen`,
      "nur der Suchbegriff oder die Kennung des Künstlers und unser Zugangsschlüssel",
      "keine E-Mail-Adresse, keine IP-Adresse des Creators und nichts über Besucher",
      "Wir speichern die Verbindung (Anbieter, Kennung, Name und Ticketmaster-Seite des Künstlers)",
      "die kommenden Termine (Name der Veranstaltung, Datum, Uhrzeit, Zeitzone, Ort, Veranstaltungsort, Land, Ticket-Link, Status der Veranstaltung)",
      "Vergangene Termine löschen wir spätestens zwei Tage nach dem Termin.",
      // New shows (ADR 0104, follow-up; event_feed_seen): what is kept, why, and until when.
      "welche Termine wir schon abgerufen haben und wann zum ersten Mal (Kennung und Datum des Termins, Zeitpunkt des ersten Abrufs), damit der Creator neue Termine erkennt; auch das löschen wir spätestens zwei Tage nach dem Termin.",
      "Trennt der Creator die Verbindung, löschen wir sie nach 7 Tagen; mit dem Konto sofort.",
      "löschen die Zahl nach 30 Tagen",
      "Besucher einer Creator-Seite laden dabei nichts von Ticketmaster.",
      `Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.transfer}`,
    ]) {
      expect(on, needle).toContain(needle);
    }
    // The section has four paragraphs and the retention list one line more; nothing else changes.
    expect(doc.length).toBe(datenschutz().length + 5);
    // It stands after the creator pages (and their counting, while pages are counted), before the AI.
    const full = datenschutz({ statistics: true, publishing: true, tourDates: true });
    const heading = (text: string) => full.findIndex((block) => block.kind === "h2" && (block.id === text || block.text === text));
    expect(heading("creator-pages")).toBeLessThan(heading("statistik"));
    expect(heading("statistik")).toBeLessThan(heading("ticketmaster"));
    expect(heading("ticketmaster")).toBeLessThan(heading("KI-Funktionen"));
    expect(full[heading("ticketmaster") + 5]).toEqual({ kind: "h2", text: "KI-Funktionen" });
    // The retention line comes last before "Alles Übrige", after manual publishing's.
    const list = full.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    const items = list?.kind === "list" ? list.items : [];
    expect(items.at(-2)).toBe(retention);
    expect(items.at(-3)).toMatch(/^Die veröffentlichte Fassung/);
    expect(textOf(datenschutz())).not.toContain(retention);
    // Its only brackets are the lawyer's notes: where it comes from, and the transfer.
    for (const bracket of textOf(full).match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
    expect(on.match(/\[[^\]]*\]/g)).toEqual(expect.arrayContaining([REVIEW.provider, REVIEW.transfer]));
    expect(Object.values(REVIEW)).toContain(REVIEW.provider);
    expect(ALLOWED_PLACEHOLDERS).toContain(REVIEW.provider);
  });

  it("describe the smart music link in the Datenschutz only while it runs, naming exactly the services asked (ADR 0123)", () => {
    const retention =
      "Musik-Links: Antworten der Musikdienste bis zu 24 Stunden im Arbeitsspeicher unseres Servers, manche bis zu einem Tag im Zwischenspeicher unseres Hosters; wer gesucht hat, speichern wir nicht.";
    const anchor = (doc: LegalDoc) => doc.findIndex((block) => block.kind === "h2" && block.id === "musik-links");
    for (const options of [{}, { musicStores: [] }, { statistics: true, publishing: true, tourDates: true, fans: true }]) {
      const off = datenschutz(options);
      expect(anchor(off), JSON.stringify(options)).toBe(-1);
      expect(textOf(off)).not.toContain("Musik-Links");
      expect(textOf(off)).not.toContain("Deezer");
    }

    // The default build: the keyless services, Spotify's oEmbed included.
    const keyless = textOf(datenschutz({ musicStores: ["deezer", "applemusic", "spotify"] }));
    expect(keyless).toContain(`Dafür fragt unser Server die öffentlichen Schnittstellen von Deezer, Apple (iTunes) und Spotify. ${REVIEW.check}`);
    expect(keyless).not.toContain("YouTube (Google)");
    expect(keyless).not.toContain("TIDAL");
    expect(keyless).not.toContain("Anghami");
    const every = textOf(datenschutz({ musicStores: ["deezer", "applemusic", "spotify", "youtubemusic", "tidal"] }));
    expect(every).toContain("von Deezer, Apple (iTunes), Spotify, YouTube (Google) und TIDAL.");
    expect(textOf(datenschutz({ musicStores: ["deezer"] }))).toContain("die öffentlichen Schnittstellen von Deezer.");

    const doc = datenschutz({ musicStores: ["deezer", "applemusic", "spotify"] });
    expect(doc[anchor(doc)]).toEqual({ kind: "h2", text: "Musik-Links", id: "musik-links" });
    for (const needle of [
      "nur Angaben zur Veröffentlichung (der eingefügte Link oder seine Kennung, Titel, Name des Künstlers, die Codes der Veröffentlichung ISRC und UPC)",
      "keine E-Mail-Adresse, keine IP-Adresse des Creators und nichts über Besucher",
      "bis zu 24 Stunden im Arbeitsspeicher unseres Servers",
      "manche zusätzlich bis zu einem Tag im Zwischenspeicher unseres Hosters",
      "Wer gesucht hat, speichern wir dabei nicht.",
      "Besucher einer Creator-Seite laden dabei nichts von diesen Diensten.",
      `Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.transfer}`,
    ]) {
      expect(keyless, needle).toContain(needle);
    }
    // Four paragraphs and one retention line; nothing else changes.
    expect(doc.length).toBe(datenschutz().length + 5);
    // After the tour dates, before the AI; its retention line comes last before "Alles Übrige".
    const full = datenschutz({ statistics: true, publishing: true, tourDates: true, musicStores: ["deezer"] });
    const heading = (text: string) => full.findIndex((block) => block.kind === "h2" && (block.id === text || block.text === text));
    expect(heading("ticketmaster")).toBeLessThan(heading("musik-links"));
    expect(full[heading("musik-links") + 5]).toEqual({ kind: "h2", text: "KI-Funktionen" });
    const list = full.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    const items = list?.kind === "list" ? list.items : [];
    expect(items.at(-2)).toBe(retention);
    expect(items.at(-3)).toMatch(/^Tourdaten von Ticketmaster/);
    for (const bracket of textOf(full).match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
    // With the fan list on as well: the music services follow it, in the text and in the retention list.
    const both = datenschutz({ statistics: true, publishing: true, tourDates: true, fans: true, musicStores: ["deezer"] });
    const at = (id: string) => both.findIndex((block) => block.kind === "h2" && (block.id === id || block.text === id));
    expect(at("ticketmaster")).toBeLessThan(at("fan-list"));
    expect(at("fan-list") + 6).toBe(at("musik-links"));
    expect(both[at("musik-links") + 5]).toEqual({ kind: "h2", text: "KI-Funktionen" });
    expect(both.length).toBe(full.length + 6);
    const bothList = both.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    expect((bothList?.kind === "list" ? bothList.items : []).slice(-4, -1)).toEqual([expect.stringMatching(/^Tourdaten von Ticketmaster/), expect.stringMatching(/^Fan-Listen:/), retention]);
    // The AGB do not change with it.
    expect(agb({ musicStores: ["deezer"] })).toEqual(agb());
    // legalOptions() carries the build's services into the page.
    music.stores = ["deezer", "applemusic"];
    expect(textOf(datenschutz(legalOptions()))).toContain("von Deezer und Apple (iTunes).");
  });

  it("describe connecting AI assistants in the Datenschutz only while creators can (ADR 0126), after the AI functions", () => {
    const anchor = (doc: LegalDoc) => doc.findIndex((block) => block.kind === "h2" && block.id === "ki-assistenten");
    const retention =
      "KI-Assistenten: Vorschläge bis 30 Tage nach ihrer letzten Änderung, getrennte Verbindungen 30 Tage, Zugangsschlüssel eine Stunde (zum Erneuern 30 Tage), Anmeldeanfragen und Codes einen Tag nach ihrem Ablauf.";
    for (const options of [{}, { statistics: true, publishing: true, tourDates: true }, { assistants: false }]) {
      const off = datenschutz(options);
      expect(anchor(off), JSON.stringify(options)).toBe(-1);
      expect(textOf(off)).not.toContain("Model Context Protocol");
      expect(textOf(off)).not.toContain(retention);
    }
    const doc = datenschutz({ assistants: true });
    const on = textOf(doc);
    expect(doc[anchor(doc)]).toEqual({ kind: "h2", text: "KI-Assistenten", id: "ki-assistenten" });
    for (const needle of [
      "der eigene Connectoren nach dem Model Context Protocol (MCP) unterstützt",
      "erlauben sie in Ihrem Linkyo-Konto",
      "die Texte, Links und Blöcke Ihrer Seite und ihr Design,",
      "E-Mail-Adressen und Telefonnummern entfernen wir vorher aus Texten und Links.",
      "Fotos, Ihr Impressum, Ihre E-Mail-Adresse und Angaben über Besucher übermitteln wir nicht",
      "wird erst Teil Ihrer Seite, wenn Sie es in Ihrem Konto übernehmen",
      "Zugangsschlüssel nur als Prüfwert (gültig eine Stunde, zum Erneuern 30 Tage)",
      "Vorschläge löschen wir 30 Tage nach ihrer letzten Änderung, getrennte Verbindungen nach 30 Tagen",
      "unter „Einstellungen“ › „KI-Assistenten“ trennen",
    ]) {
      expect(on, needle).toContain(needle);
    }
    // A heading, five paragraphs and a list, and one retention line; after the AI functions, before the page service.
    expect(doc.length).toBe(datenschutz().length + 7);
    const heading = (text: string) => doc.findIndex((block) => block.kind === "h2" && (block.id === text || block.text === text));
    expect(heading("KI-Funktionen")).toBeLessThan(heading("ki-assistenten"));
    expect(doc[heading("ki-assistenten") + 7]).toEqual({ kind: "h2", text: "Seitenservice" });
    const list = doc.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    expect(list?.kind === "list" ? list.items.at(-2) : undefined).toBe(retention);
    for (const bracket of on.match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
    // The contract terms do not change with it.
    expect(agb({ assistants: true })).toEqual(agb());
  });

  it("keep the AGB's § 3 paragraph on dates from connected services in every build, with or without tour dates (ADR 0104)", () => {
    const paragraph =
      "Übernimmt Linkyo Termine aus verbundenen Diensten (etwa Ticketmaster), zeigen wir sie so, wie der Dienst sie liefert. " +
      `Für ihre Richtigkeit und Vollständigkeit und für die Verfügbarkeit der Verbindung stehen wir, soweit gesetzlich zulässig, nicht ein. ${REVIEW.check}`;
    for (const options of [undefined, {}, { tourDates: false }, { tourDates: true }, { statistics: true, publishing: true, tourDates: true }]) {
      const doc = agb(options);
      const at = doc.findIndex((block) => block.kind === "p" && block.text === paragraph);
      expect(at, JSON.stringify(options)).toBeGreaterThan(-1);
      // Inside § 3 Linkyo Free, after its first sentence and before § 4.
      expect(doc[at - 2]).toEqual({ kind: "h2", text: "§ 3 Linkyo Free" });
      expect(doc[at + 1]).toEqual({ kind: "h2", text: "§ 4 Linkyo Pro" });
      expect(textOf(doc)).toContain("soweit gesetzlich zulässig");
    }
    // The switch never changes the contract terms: what a customer receives is the same before and after the key is set.
    expect(agb({ tourDates: true })).toEqual(agb());
    expect(agb({ publishing: true, tourDates: true })).toEqual(agb({ publishing: true }));
    feeds.on = true;
    expect(agb(legalOptions())).toEqual(agb({ publishing: manualPublishingEnabled }));
  });

  it("name every stored part of a fan's sign-up in the fan list's Datenschutz (ADR 0122)", () => {
    // Each column of public.fan_subscribers, as the notice names it. Not named: the row's own key, the creator's account
    // (the section says whose list it is) and the status (pending, confirmed, unsubscribed: what the section describes).
    const words: Record<string, string> = {
      email: "Ihre E-Mail-Adresse",
      source_block: "über welches Formular der Seite Sie sich eingetragen haben",
      locale: "die Sprache der Seite",
      consent_version: "welche Fassung des Einwilligungstexts Sie gesehen haben (Versionsangabe",
      consent_hash: "und Prüfwert)",
      consented_at: "den Zeitpunkt der Anmeldung",
      created_at: "den Zeitpunkt der Anmeldung",
      mailed_at: "des Versands der Bestätigungs-E-Mail",
      confirmed_at: "und der Bestätigung",
      confirm_hash: "Für die Links in den E-Mails speichern wir nur Prüfwerte, nie die Links selbst.",
      unsubscribe_hash: "Für die Links in den E-Mails speichern wir nur Prüfwerte, nie die Links selbst.",
      confirm_until: "sobald der Link nach 7 Tagen abgelaufen ist",
      unsubscribed_at: "nur die Angabe, dass sich jemand abgemeldet hat, bleibt ohne Adresse 30 Tage",
    };
    const unnamed = ["id", "profile_id", "status"];
    const columns = fanColumns();
    expect(columns).toContain("email");
    expect(columns.filter((column) => !unnamed.includes(column)).sort()).toEqual(Object.keys(words).sort());
    const on = textOf(datenschutz({ fans: true }));
    for (const [column, needle] of Object.entries(words)) expect(on, column).toContain(needle);
  });

  it("describe the fan list in the Datenschutz only while it runs, with its anchor, legal basis and retention (ADR 0122)", () => {
    const anchor = (doc: LegalDoc) => doc.findIndex((block) => block.kind === "h2" && block.id === "fan-list");
    const retention =
      "Fan-Listen: unbestätigte Anmeldungen bis zum Ablauf des Bestätigungslinks nach 7 Tagen; bestätigte Adressen, bis der Fan sich abmeldet, der Creator sie löscht oder sein Konto löscht; nach einer Abmeldung die Angabe ohne Adresse 30 Tage.";
    for (const options of [{}, { statistics: true, publishing: true, tourDates: true }, { fans: false }]) {
      const off = datenschutz(options);
      expect(anchor(off), JSON.stringify(options)).toBe(-1);
      expect(textOf(off)).not.toContain("Fan-Liste");
    }
    const doc = datenschutz({ fans: true });
    const on = textOf(doc);
    expect(doc[anchor(doc)]).toEqual({ kind: "h2", text: "Fan-Listen auf Creator-Seiten", id: "fan-list" });
    for (const needle of [
      "Verantwortlich für eine Fan-Liste ist der Creator",
      `Linkyo führt die Liste in seinem Auftrag und nach seinen Weisungen (Art. 28 DSGVO). ${REVIEW.check}`,
      "Ihre IP-Adresse verarbeiten wir nur kurz im Arbeitsspeicher des Servers",
      "Das Formular setzt kein Cookie, speichert nichts auf Ihrem Gerät und lädt nichts von Dritten.",
      "E-Mail-Dienstleister mit Sitz in der EU",
      "(Double-Opt-in)",
      "Erst wenn Sie ihn öffnen und bestätigen, steht Ihre Adresse in der Fan-Liste, und erst dann sieht der Creator sie.",
      "Melden Sie sich ab, löschen wir Ihre Adresse sofort",
      "mit seinem Konto löschen wir seine ganze Liste",
      "Ihre Adresse geben wir nicht an den KI-Anbieter und nicht in die Zählung der Besuche.",
      "Unser Team sieht nur die Zahl der Adressen einer Liste, nie die Adressen.",
      "Art. 6 Abs. 1 lit. a DSGVO",
      "Art. 7 Abs. 3 DSGVO",
      retention,
    ]) {
      expect(on, needle).toContain(needle);
    }
    // Five paragraphs and a heading, one retention line; nothing else changes.
    expect(doc.length).toBe(datenschutz().length + 6);
    // After the creator pages and the tour dates, before the AI; its retention line last before "Alles Übrige".
    const full = datenschutz({ statistics: true, publishing: true, tourDates: true, fans: true });
    const heading = (text: string) => full.findIndex((block) => block.kind === "h2" && (block.id === text || block.text === text));
    expect(heading("ticketmaster")).toBeLessThan(heading("fan-list"));
    expect(heading("fan-list")).toBeLessThan(heading("KI-Funktionen"));
    expect(full[heading("fan-list") + 6]).toEqual({ kind: "h2", text: "KI-Funktionen" });
    const list = full.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    const items = list?.kind === "list" ? list.items : [];
    expect(items.at(-2)).toBe(retention);
    expect(items.at(-3)).toMatch(/^Tourdaten von Ticketmaster/);
    for (const bracket of textOf(full).match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
  });

  it("name every stored part of an own domain in the Datenschutz (ADR 0125)", () => {
    // Each column of public.custom_domains, as the notice names it. Not named: the row's key, the account it belongs
    // to and the technical time of the last change.
    const words: Record<string, string> = {
      hostname: "speichern wir die Domain",
      token: "einen zufälligen Prüfwert für den TXT-Eintrag",
      status: "den Stand der Einrichtung",
      created_at: "eingetragen",
      verified_at: "bestätigt",
      active_at: "freigeschaltet",
      last_checked_at: "zuletzt geprüft",
      last_error: "den letzten Prüffehler",
      vercel_records: "die DNS-Einträge, die unser Hosting-Anbieter für die Domain verlangt",
    };
    const unnamed = ["id", "profile_id", "updated_at"];
    const migrations = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
    const sql = readFileSync(path.join(migrations, readdirSync(migrations).find((name) => name.endsWith("_custom_domains.sql")) ?? ""), "utf8");
    const table = /create table public\.custom_domains \(([\s\S]*?)\n\);/.exec(sql)?.[1] ?? "";
    const columns = [...table.matchAll(/^ {2}([a-z_]+) (?:uuid|text|jsonb|timestamptz)\b/gm)].map((match) => match[1] ?? "");
    expect(columns.filter((column) => !unnamed.includes(column)).sort()).toEqual(Object.keys(words).sort());
    const section = textOf(datenschutz({ domains: true }).filter((block) => block.kind === "p" && block.text.includes("eigenen Domain")));
    for (const [column, word] of Object.entries(words)) expect(section, column).toContain(word);
  });

  it("describe own domains in the Datenschutz only while they run (ADR 0125)", () => {
    const retention = "Eigene Domain: bis Sie sie entfernen oder Ihr Konto löschen; dann melden wir sie auch bei Vercel ab.";
    const anchor = (doc: LegalDoc) => doc.findIndex((block) => block.kind === "h2" && block.id === "eigene-domain");
    for (const options of [{}, { statistics: true, publishing: true, tourDates: true }, { domains: false }]) {
      const off = datenschutz(options);
      expect(anchor(off), JSON.stringify(options)).toBe(-1);
      expect(textOf(off), JSON.stringify(options)).not.toContain("eigenen Domain");
      expect(textOf(off)).not.toContain(retention);
    }

    const doc = datenschutz({ domains: true });
    const on = textOf(doc);
    expect(doc[anchor(doc)]).toEqual({ kind: "h2", text: "Eigene Domain", id: "eigene-domain" });
    for (const needle of [
      "Creator mit Linkyo Pro können ihre Seite unter einer eigenen Domain zeigen.",
      "fragt unser Server das öffentliche DNS nach den Einträgen der Domain; bestätigte Domains prüfen wir einmal am Tag erneut.",
      "melden wir die Domain bei Vercel an",
      "Vercel erhält dabei nur die Domain, keine Angaben über den Creator oder über Besucher.",
      "Die Domain selbst ist öffentlich",
      `Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.check}`,
    ]) {
      expect(on, needle).toContain(needle);
    }
    // The section has four paragraphs and the retention list one line more; nothing else changes.
    expect(doc.length).toBe(datenschutz().length + 5);
    // It stands after tour dates, before the AI; its retention line last before "Alles Übrige".
    const full = datenschutz({ statistics: true, publishing: true, tourDates: true, domains: true });
    const heading = (text: string) => full.findIndex((block) => block.kind === "h2" && (block.id === text || block.text === text));
    expect(heading("ticketmaster")).toBeLessThan(heading("eigene-domain"));
    expect(full[heading("eigene-domain") + 5]).toEqual({ kind: "h2", text: "KI-Funktionen" });
    const list = full.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    const items = list?.kind === "list" ? list.items : [];
    expect(items.at(-2)).toBe(retention);
    expect(items.at(-3)).toMatch(/^Tourdaten von Ticketmaster/);
    for (const bracket of textOf(full).match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
  });

  it("keep the AGB's annex on processing for the fan list in every build, last, marked for the lawyer (ADR 0122)", () => {
    for (const options of [undefined, {}, { fans: false }, { fans: true }, { statistics: true, publishing: true, tourDates: true, fans: true }]) {
      const doc = agb(options);
      const at = doc.findIndex((block) => block.kind === "h2" && block.id === "avv");
      expect(at, JSON.stringify(options)).toBeGreaterThan(-1);
      expect(doc[at]).toEqual({ kind: "h2", text: "Anlage: Auftragsverarbeitung für die Fan-Liste (Art. 28 DSGVO)", id: "avv" });
      // After § 10, and the AGB's last part.
      expect(doc.findIndex((block) => block.kind === "h2" && block.text === "§ 10 Schlussbestimmungen")).toBeLessThan(at);
      expect(doc.slice(at + 1).some((block) => block.kind === "h2")).toBe(false);
      const annex = textOf(doc.slice(at));
      for (const needle of [
        "Für die Fan-Liste sind Sie Verantwortlicher im Sinne der DSGVO, wir verarbeiten die Daten Ihrer Fans in Ihrem Auftrag.",
        REVIEW.check,
        REVIEW.transfer,
        "Gegenstand und Dauer",
        "Weisungen",
        "Unterauftragsverarbeiter",
        "nicht an den KI-Anbieter",
        "Unbestätigte Anmeldungen löschen wir nach 7 Tagen, Adressen nach einer Abmeldung sofort, die ganze Liste mit Ihrem Konto.",
      ]) {
        expect(annex, needle).toContain(needle);
      }
    }
    // The switch never changes the contract terms.
    expect(agb({ fans: true })).toEqual(agb());
    fans.on = true;
    expect(agb(legalOptions())).toEqual(agb({ publishing: manualPublishingEnabled }));
  });

  it("keep the AGB's § 4 item on an own domain in every build, with or without the Vercel token (ADR 0125)", () => {
    const item =
      "Bietet Linkyo Pro eine eigene Domain an, bleibt die Domain Ihre: Sie besitzen sie bei Ihrem Anbieter und richten die nötigen DNS-Einträge dort selbst ein. " +
      "Endet Pro, leiten wir Besucher der Domain auf Ihre Linkyo-Adresse weiter, bis Sie die Domain entfernen. " +
      `Für die Einträge und die Erreichbarkeit der Domain bei Ihrem Anbieter stehen wir, soweit gesetzlich zulässig, nicht ein. ${REVIEW.check}`;
    for (const options of [undefined, {}, { domains: false }, { domains: true }, { statistics: true, publishing: true, tourDates: true, domains: true }]) {
      const doc = agb(options);
      const pro = doc.findIndex((block) => block.kind === "h2" && block.text === "§ 4 Linkyo Pro");
      const items = doc[pro + 1]?.kind === "list" ? (doc[pro + 1] as { items: readonly string[] }).items : [];
      expect(items, JSON.stringify(options)).toContain(item);
    }
    expect(agb({ domains: true })).toEqual(agb());
    domains.on = true;
    expect(agb(legalOptions())).toEqual(agb({ publishing: manualPublishingEnabled }));
  });

  it("give the contract e-mails the AGB the site shows with the same options (§ 312f BGB)", () => {
    const t = emailTranslator("de", de);
    feeds.on = true;
    fans.on = true;
    for (const options of [{}, { statistics: true }, { publishing: true }, { tourDates: true }, { fans: true }, legalOptions()]) {
      const blocks = contractTexts(t, "de", SITE, options);
      expect(blocks.filter((block) => block.kind === "legal").at(-1)).toEqual({ kind: "legal", doc: agb(options) });
    }
  });
});
