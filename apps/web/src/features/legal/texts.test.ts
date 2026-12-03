import { afterEach, describe, expect, it, vi } from "vitest";

import { contractTexts } from "@/features/email/templates/order-confirmation";
import { emailTranslator } from "@/features/email/templates/render";
import { manualPublishingEnabled } from "@/lib/flags";
import de from "@/messages/de.json";

import { COMPANY } from "./company";
import { legalOptions } from "./options";
import { agb, ALLOWED_PLACEHOLDERS, datenschutz, impressum, LEGAL_TEXT_LOCALES, musterWiderrufsformular, REVIEW, widerrufsbelehrung, type LegalDoc } from "./texts";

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
  });

  it("follow the build's switches: the counting only with LINKYO_ANALYTICS=on, manual publishing with its build flag", () => {
    vi.stubEnv("LINKYO_ANALYTICS", undefined);
    expect(legalOptions()).toEqual({ statistics: false, publishing: manualPublishingEnabled });
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(legalOptions()).toEqual({ statistics: true, publishing: manualPublishingEnabled });
  });

  it("render the Datenschutz and the AGB as before: no options is every switch off", () => {
    expect(datenschutz({ statistics: false, publishing: false })).toEqual(datenschutz());
    expect(agb({ publishing: false })).toEqual(agb());
    vi.stubEnv("LINKYO_ANALYTICS", "on");
    expect(datenschutz(legalOptions())).toEqual(datenschutz({ statistics: true, publishing: manualPublishingEnabled }));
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

  it("give the contract e-mails the AGB the site shows with the same options (§ 312f BGB)", () => {
    const t = emailTranslator("de", de);
    for (const options of [{}, { statistics: true }, { publishing: true }, legalOptions()]) {
      const blocks = contractTexts(t, "de", SITE, options);
      expect(blocks.filter((block) => block.kind === "legal").at(-1)).toEqual({ kind: "legal", doc: agb(options) });
    }
  });
});
