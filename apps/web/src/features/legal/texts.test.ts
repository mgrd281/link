import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { feedShowSchema } from "@linkyo/blocks";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { contractTexts } from "@/features/email/templates/order-confirmation";
import { emailTranslator } from "@/features/email/templates/render";
import { bookingsEnabled, manualPublishingEnabled } from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { avv, AVV_NOT_OPEN } from "./avv";
import { AVV_NEWEST, AVV_VERSIONS } from "./avv-versions";
import { bookingPrivacy } from "./booking-privacy";
import { BOOKING_TERMS_NOT_OPEN, bookingTerms } from "./booking-terms";
import { COMPANY } from "./company";
import { legalOptions } from "./options";
import { agb, ALLOWED_PLACEHOLDERS, datenschutz, impressum, LEGAL_TEXT_LOCALES, musterWiderrufsformular, REVIEW, widerrufsbelehrung, type LegalDoc } from "./texts";

/** Tour dates' switch (ADR 0104), set per test: `eventFeedsEnabled()` reads the key and real accounts. */
const feeds = vi.hoisted(() => ({ on: false }));
vi.mock("@/features/event-feeds/server/config", () => ({ eventFeedsEnabled: () => feeds.on }));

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
const DOCS: Record<string, LegalDoc> = { impressum: impressum(), datenschutz: datenschutz(), agb: agb(), widerrufsbelehrung: widerrufsbelehrung(SITE), avv: avv(AVV_NEWEST) };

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

describe("legal texts", () => {
  it("has German texts only, for now", () => {
    expect(LEGAL_TEXT_LOCALES).toEqual(["de"]);
  });

  it("quotes the Muster-Widerrufsformular word for word, with our data in the trader's slot", () => {
    const filled = MUSTER_VERBATIM.map((line) => line.replace(TRADER_SLOT, `${COMPANY.name}, ${COMPANY.address}, ${COMPANY.email}`));
    expect(musterWiderrufsformular()).toEqual(filled);
    const form = widerrufsbelehrung(SITE).find((block) => block.kind === "lines" && block.lines[0]?.startsWith("(Wenn Sie den Vertrag"));
    expect(form?.kind === "lines" ? form.lines : []).toEqual(filled);
  });

  it("takes every bracketed placeholder from COMPANY (or is the mark of a sentence not released yet)", () => {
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
    expect(privacy).toContain("[Übermittlungsgrundlage: EU-US Data Privacy Framework / Standardvertragsklauseln – noch nicht freigegeben]");
    expect(privacy).toContain("[Abgleich mit dem Vertrag zur Auftragsverarbeitung – noch nicht freigegeben]");
    expect(privacy).toContain("Fotos senden wir nie");
    expect(privacy).toContain("30 Tage nach Abschluss der Bestellung");
    expect(privacy).toContain("3 Jahre");
    expect(privacy).toContain("10 Jahre (§ 147 Abgabenordnung)");
    expect(privacy).toContain("js.stripe.com");
  });

  it("has the anchors the creator pages link to", () => {
    expect(DOCS.impressum?.some((block) => block.kind === "h2" && block.id === "melden")).toBe(true);
    expect(DOCS.datenschutz?.some((block) => block.kind === "h2" && block.id === "creator-pages")).toBe(true);
    // What the booking form, its e-mails and the dashboard link to.
    expect(DOCS.datenschutz?.some((block) => block.kind === "h2" && block.id === "terminbuchung")).toBe(true);
    expect(DOCS.agb?.some((block) => block.kind === "h3" && block.id === "terminbuchung")).toBe(true);
    // An anchor names one place.
    for (const [name, doc] of Object.entries(DOCS)) {
      const ids = doc.flatMap((block) => ("id" in block && block.id ? [block.id] : []));
      expect(new Set(ids).size, name).toBe(ids.length);
    }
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
    // Brackets in the counting text are marks or company data only.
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
    // names it in both texts, marked until it is released.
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
  });

  it("follow the build's switches: the counting only with LINKYO_ANALYTICS=on, manual publishing with its build flag, tour dates with eventFeedsEnabled(), bookings with their flag", () => {
    vi.stubEnv("LINKYO_ANALYTICS", undefined);
    expect(legalOptions()).toEqual({ statistics: false, publishing: manualPublishingEnabled, tourDates: false, bookings: bookingsEnabled });
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: false, bookings: bookingsEnabled });
    feeds.on = true;
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, bookings: bookingsEnabled });
  });

  it("render the Datenschutz and the AGB as before: no options is every switch off", () => {
    expect(datenschutz({ statistics: false, publishing: false, tourDates: false, bookings: false })).toEqual(datenschutz());
    expect(agb({ publishing: false, tourDates: false, bookings: false })).toEqual(agb());
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(datenschutz(legalOptions())).toEqual(datenschutz({ statistics: true, publishing: manualPublishingEnabled, bookings: bookingsEnabled }));
    feeds.on = true;
    expect(datenschutz(legalOptions())).toEqual(datenschutz({ statistics: true, publishing: manualPublishingEnabled, tourDates: true, bookings: bookingsEnabled }));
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
    expect(items.at(-3)).toBe(passages[1]);
    // The AGB keep the sentence before it, and the new one is marked.
    expect(textOf(agb({ publishing: true }))).toContain(`erst wenn Sie ihn übernehmen, wird er Ihre Seite. ${passages[2] ?? ""} ${REVIEW.check}`);
    // Only marks and company data in brackets; the rest of each document unchanged.
    for (const bracket of on.match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
    expect(datenschutz({ publishing: true }).length).toBe(datenschutz().length);
    expect(agb({ publishing: true }).length).toBe(agb().length);
  });

  it("name every part of a stored show in the tour dates' Datenschutz (ADR 0104)", () => {
    // Each field a provider's show is stored with (public.event_feeds.items), as the notice names it. Not named: the
    // provider's own key of the show, and its status, which is "on sale" for every stored show.
    const words: Record<string, string> = {
      name: "Name der Veranstaltung",
      date: "Datum",
      time: "Uhrzeit",
      timezone: "Zeitzone",
      city: "Ort",
      venue: "Veranstaltungsort",
      country: "Land",
      url: "Ticket-Link",
    };
    const unnamed = ["id", "status"];
    expect(Object.keys(feedShowSchema.shape).filter((field) => !unnamed.includes(field)).sort()).toEqual(Object.keys(words).sort());
    const listed = /die kommenden Termine \(([^)]*)\)/.exec(textOf(datenschutz({ tourDates: true })))?.[1]?.split(", ") ?? [];
    expect([...listed].sort()).toEqual(Object.values(words).sort());
  });

  it("describe tour dates from Ticketmaster in the Datenschutz only while they run (ADR 0104)", () => {
    const section = "Tourdaten von Ticketmaster";
    const retention = "Tourdaten von Ticketmaster: kommende Termine bis spätestens zwei Tage nach dem Termin, die Verbindung bis 7 Tage nach dem Trennen, die Zahl der Abfragen eines Kontos 30 Tage.";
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
      "die kommenden Termine (Name der Veranstaltung, Datum, Uhrzeit, Zeitzone, Ort, Veranstaltungsort, Land, Ticket-Link)",
      "Vergangene Termine löschen wir spätestens zwei Tage nach dem Termin.",
      "Trennt der Creator die Verbindung, löschen wir sie nach 7 Tagen; mit dem Konto sofort.",
      "löschen die Zahl nach 30 Tagen",
      "Besucher einer Creator-Seite laden dabei nichts von Ticketmaster.",
      `Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). ${REVIEW.transfer}`,
    ]) {
      expect(on, needle).toContain(needle);
    }
    // The section has four paragraphs and the retention list one line more; nothing else changes.
    expect(doc.length).toBe(datenschutz().length + 5);
    // It stands after the creator pages (and their counting, while pages are counted), before bookings.
    const full = datenschutz({ statistics: true, publishing: true, tourDates: true });
    const heading = (text: string) => full.findIndex((block) => block.kind === "h2" && (block.id === text || block.text === text));
    expect(heading("creator-pages")).toBeLessThan(heading("statistik"));
    expect(heading("statistik")).toBeLessThan(heading("ticketmaster"));
    expect(full[heading("ticketmaster") + 5]).toEqual({ kind: "h2", text: "Terminbuchung auf Creator-Seiten", id: "terminbuchung" });
    // The retention line comes last before "Alles Übrige", after manual publishing's.
    const list = full.find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Alles Übrige")));
    const items = list?.kind === "list" ? list.items : [];
    expect(items.at(-3)).toBe(retention);
    expect(items.at(-4)).toMatch(/^Die veröffentlichte Fassung/);
    expect(textOf(datenschutz())).not.toContain(retention);
    // Its only brackets are the marks: where it comes from, and the transfer.
    for (const bracket of textOf(full).match(/\[[^\]]*\]/g) ?? []) expect(ALLOWED_PLACEHOLDERS, bracket).toContain(bracket);
    expect(on.match(/\[[^\]]*\]/g)).toEqual(expect.arrayContaining([REVIEW.provider, REVIEW.transfer]));
    expect(Object.values(REVIEW)).toContain(REVIEW.provider);
    expect(ALLOWED_PLACEHOLDERS).toContain(REVIEW.provider);
  });

  it("keep the AGB's § 3 paragraph on dates from connected services in every build, with or without tour dates (ADR 0104)", () => {
    const paragraph =
      "Übernimmt Linkyo Veranstaltungstermine aus verbundenen Diensten (etwa Ticketmaster), zeigen wir sie so, wie der Dienst sie liefert. " +
      `Für ihre Richtigkeit und Vollständigkeit und für die Verfügbarkeit der Verbindung stehen wir, soweit gesetzlich zulässig, nicht ein. ${REVIEW.check}`;
    for (const options of [undefined, {}, { tourDates: false }, { tourDates: true }, { statistics: true, publishing: true, tourDates: true }]) {
      const doc = agb(options);
      const at = doc.findIndex((block) => block.kind === "p" && block.text === paragraph);
      expect(at, JSON.stringify(options)).toBeGreaterThan(-1);
      // Inside § 3 Linkyo Free, after its first sentence and before the part on bookings.
      expect(doc[at - 2]).toEqual({ kind: "h2", text: "§ 3 Linkyo Free" });
      expect(doc[at + 1]).toEqual({ kind: "h3", text: "Terminbuchung", id: "terminbuchung" });
      expect(textOf(doc)).toContain("soweit gesetzlich zulässig");
    }
    // The switch never changes the contract terms: what a customer receives is the same before and after the key is set.
    expect(agb({ tourDates: true })).toEqual(agb());
    expect(agb({ publishing: true, tourDates: true })).toEqual(agb({ publishing: true }));
    feeds.on = true;
    expect(agb(legalOptions())).toEqual(agb({ publishing: manualPublishingEnabled, bookings: bookingsEnabled }));
  });

  it("give the contract e-mails the AGB the site shows with the same options (§ 312f BGB)", () => {
    const t = emailTranslator("de", de);
    feeds.on = true;
    for (const options of [{}, { statistics: true }, { publishing: true }, { tourDates: true }, { bookings: true }, legalOptions()]) {
      const blocks = contractTexts(t, "de", SITE, options);
      expect(blocks.filter((block) => block.kind === "legal").at(-1)).toEqual({ kind: "legal", doc: agb(options) });
    }
  });
});

describe("the texts on bookings (ADR 0142)", () => {
  const FULL = { statistics: true, publishing: true, tourDates: true } as const;
  const NOT_OPEN = "Die Terminbuchung ist noch nicht freigeschaltet; dieser Abschnitt gilt ab ihrem Start.";
  /** The blocks from an anchor's heading to the next heading of its rank. */
  const part = (doc: LegalDoc, kind: "h2" | "h3") => {
    const start = doc.findIndex((block) => block.kind === kind && block.id === "terminbuchung");
    const end = doc.findIndex((block, index) => index > start && (block.kind === "h2" || block.kind === kind));
    return doc.slice(start, end);
  };

  it("stand in the Datenschutz and the AGB in every build, whole", () => {
    for (const options of [{}, { bookings: true }, { ...FULL, bookings: true }]) {
      expect(part(datenschutz(options), "h2"), JSON.stringify(options)).toEqual(bookingPrivacy("bookings" in options));
      expect(part(agb(options), "h3").slice("bookings" in options ? 1 : 2), JSON.stringify(options)).toEqual(bookingTerms(AVV_NEWEST));
    }
    expect(part(agb(), "h3")[0]).toEqual({ kind: "h3", text: "Terminbuchung", id: "terminbuchung" });
    expect(bookingTerms(AVV_NEWEST)[0]).toEqual({ kind: "p", text: `Fassung ${AVV_NEWEST}, dieselbe wie beim Vertrag zur Auftragsverarbeitung.` });
    // The part of the AGB ends § 3.
    const doc = agb();
    expect(doc[doc.findIndex((block) => block === bookingTerms(AVV_NEWEST).at(-1)) + 1]).toEqual({ kind: "h2", text: "§ 4 Linkyo Pro" });
  });

  it("say at their head that bookings are not open while the flag is off, and nothing else depends on it", () => {
    const without = (doc: LegalDoc, sentence: string) => doc.filter((block) => !(block.kind === "p" && block.text === sentence));
    for (const [text, sentence] of [[datenschutz, NOT_OPEN], [agb, BOOKING_TERMS_NOT_OPEN]] as const) {
      const off = text(FULL);
      const on = text({ ...FULL, bookings: true });
      const at = off.findIndex((block) => "id" in block && block.id === "terminbuchung");
      expect(off[at + 1]).toEqual({ kind: "p", text: sentence });
      expect(textOf(on)).not.toContain("noch nicht freigeschaltet");
      expect(without(off, sentence)).toEqual(on);
      expect(off.length).toBe(on.length + 1);
    }
    // The contract's own sentence stands above it, on the page (app/[locale]/(legal)/avv), never in a version.
    expect(AVV_NOT_OPEN).toContain("noch nicht freigeschaltet");
    for (const version of AVV_VERSIONS) expect(textOf([...avv(version), ...bookingTerms(version)]), version).not.toContain("noch nicht freigeschaltet");
  });

  it("come right before the AI in the Datenschutz, after everything on creator pages", () => {
    const doc = datenschutz({ ...FULL, bookings: true });
    const at = doc.findIndex((block) => "id" in block && block.id === "terminbuchung");
    expect(doc[at + bookingPrivacy(true).length]).toEqual({ kind: "h2", text: "KI-Funktionen" });
    for (const id of ["creator-pages", "statistik", "ticketmaster"]) expect(doc.findIndex((block) => "id" in block && block.id === id), id).toBeLessThan(at);
  });

  it("name every period in the list of retention periods, which ends with what an account keeps and what outlives it", () => {
    for (const options of [{}, { ...FULL, bookings: true }]) {
      const list = datenschutz(options).find((block) => block.kind === "list" && block.items.some((item) => item.startsWith("Anmeldeprotokolle: ")));
      const items = list?.kind === "list" ? list.items : [];
      const at = items.indexOf("Anmeldeprotokolle: 30 Tage.");
      expect(items.slice(at + 1, at + 5).map((item) => item.slice(0, 24))).toEqual([
        "Prüfwerte gegen Missbrauch bei Anmeldung und Formularen".slice(0, 24),
        "Terminbuchungen: Angaben von Besuchern".slice(0, 24),
        "Protokoll darüber, was unser Team".slice(0, 24),
        "Gesperrte IP-Adressen: 6 Monate".slice(0, 24),
      ]);
      expect(items.at(-1)).toMatch(/^Nehmen Sie bezahlte Termine an: Ihre Angaben aus dem Impressum im Nachweis über eine bezahlte Buchung, /);
      expect(items.at(-2)).toBe("Alles Übrige aus Ihrem Konto, auch alle Bilder: bis Sie Ihr Konto löschen. Beim Löschen entfernen wir Ihre Bilder aus dem Dateispeicher.");
      expect(items.filter((item) => item.startsWith("Alles Übrige"))).toHaveLength(1);
    }
  });

  it("say how long the proofs of paid bookings and withdrawals stay, as the purge keeps them", () => {
    const months = `${String(BOOKING_LIMITS.purgeProofMonths)} Monate nach`;
    const days = `${String(BOOKING_LIMITS.purgeClosedDays)} Tage`;
    expect(textOf(bookingPrivacy(true))).toContain(`${months} Vertragsschluss, bei einer Anfrage ohne Zusage ${days}. Widerruf: ${months} Eingang.`);
    expect(textOf(avv(AVV_NEWEST))).toContain(`Nachweise über bezahlte Buchungen: ${months} Vertragsschluss; Widerrufe: ${months} Eingang.`);
    expect(textOf(datenschutz())).toContain(`im Nachweis über eine bezahlte Buchung, ${months} Vertragsschluss, auch wenn Sie Ihr Konto vorher löschen.`);
    // The page's own list says the same, and calls three years only what was declared towards Linkyo.
    expect(textOf(datenschutz())).toContain(`Nachweise über kostenpflichtige Buchungen ${months} Vertragsschluss und Widerrufe solcher Buchungen ${months} Eingang;`);
    expect(textOf(datenschutz())).toContain("Widerrufs- und Kündigungserklärungen zu Verträgen mit Linkyo: 3 Jahre");
  });

  it("tell a visitor of a paid appointment what is kept, that withdrawing needs no link, and what stays after \"Meine Angaben löschen\"", () => {
    const text = textOf(bookingPrivacy(true));
    for (const words of [
      "Ihre Erklärung zum Beginn vor Ablauf der Widerrufsfrist mit Zeitpunkt",
      "die Eingangsbestätigung eines Widerrufs",
      "Widerrufen können Sie auch danach und ohne Link, über „Vertrag widerrufen“ auf der Buchungsseite.",
      "Nachweise über kostenpflichtige Buchungen und Widerrufe bleiben bis zu ihrer Frist (Art. 17 Abs. 3 lit. e DSGVO).",
      "vom Nachweis bleibt bis zu seiner Frist nur der Teil ohne Ihren Namen und Ihre E-Mail-Adresse",
      // What Linkyo answers for itself, and so where to object to it.
      "Nachweise über kostenpflichtige Buchungen und Widerrufe, nachdem der Creator sein Konto gelöscht hat, und Widerrufe, die wir keinem Creator zuordnen können;",
      "als Nachweis nach dem Löschen eines Creator-Kontos oder aus einem Widerruf verarbeiten, den wir keinem Creator zuordnen können.",
    ])
      expect(text, words).toContain(words);
  });

  it("promise no more than the code does, and name the database's provider as it is", () => {
    const everything = { ...FULL, bookings: true } as const;
    for (const doc of [bookingPrivacy(false), bookingPrivacy(true), datenschutz(everything)]) expect(textOf(doc)).not.toMatch(/anonym|keinerlei|gar keine/i);
    for (const doc of [...Object.values(DOCS), datenschutz(everything), agb(everything)]) {
      expect(textOf(doc)).not.toContain("Supabase Inc.");
      // A placeholder nobody filled in, or Markdown nobody took out.
      expect(textOf(doc)).not.toMatch(/[{}]|\*\*|^#|undefined/m);
    }
    expect(textOf(datenschutz())).toContain("Supabase Pte. Ltd. (Singapur)");
    // Two switches, not one: LINKYO_BOOKING_REMINDERS (features/bookings/server/reminders.ts) and the creator's own.
    expect(textOf(bookingPrivacy(true))).toContain("Erinnerungen senden wir nur, wenn wir sie freigeschaltet haben und der Creator sie eingestellt hat;");
  });
});

describe("nobody but the owner releases a text", () => {
  const LAWYER = /anwaltlich|vom Anwalt|kein Anwalt|by a lawyer|a lawyer review|محامٍ/;
  /** Words on the profession: a page for a lawyer, and the question whether somebody is bound to secrecy by it. */
  const PROFESSION = /^app\.(welcome\.kinds\.lawyer|bookings\.(options|setup)\.health)\./;

  it("no message says that a lawyer checks or checked something", () => {
    const strings = (node: unknown, key = ""): [string, string][] =>
      typeof node === "string" ? [[key, node]] : typeof node === "object" && node !== null ? Object.entries(node).flatMap(([name, value]) => strings(value, key ? `${key}.${name}` : name)) : [];
    for (const [locale, messages] of Object.entries({ de, en, ar })) {
      const all = strings(messages);
      expect(all.length, locale).toBeGreaterThan(3000);
      expect(all.filter(([key, text]) => LAWYER.test(text) && !PROFESSION.test(key)), locale).toEqual([]);
    }
  });

  it("nor does a file of the legal texts", () => {
    const files = readdirSync(import.meta.dirname).filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."));
    expect(files).toEqual(expect.arrayContaining(["avv.ts", "booking-privacy.ts", "booking-terms.ts", "texts.ts"]));
    for (const file of files) expect(readFileSync(path.join(import.meta.dirname, file), "utf8"), file).not.toMatch(/anwalt|lawyer/i);
  });
});
