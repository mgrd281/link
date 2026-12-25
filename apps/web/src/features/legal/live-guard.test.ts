import { describe, expect, it } from "vitest";

import { EMAIL_TRANSPORTS, LIVE_EMAIL_TRANSPORT } from "@/features/email/send";

import { avv } from "./avv";
import { AVV_VERSIONS } from "./avv-versions";
import { bookingPrivacy } from "./booking-privacy";
import { bookingTerms } from "./booking-terms";
import { COMPANY, legalReady } from "./company";
import { infoPageMarkers } from "../marketing/pages/review";

import { assertLiveReady, launchMarkers, legalDocs, legalIsDraft, reviewMarkers } from "./live-guard";
import { agb, datenschutz, REVIEW, type LegalDoc } from "./texts";

const message = "NEXT_PUBLIC_PAYMENTS=live needs the real company data and LEGAL_RELEASED=1";
const mailMessage = "NEXT_PUBLIC_PAYMENTS=live needs EMAIL_TRANSPORT=tem: contract e-mails must really go out";
const launchMessage = "LAUNCH=1 needs final legal texts";

describe("live payments gate", () => {
  it("lets test and demo builds through with placeholders and without an e-mail transport", () => {
    expect(() => assertLiveReady({ payments: "test", legalReady: false, released: undefined, emailTransport: undefined })).not.toThrow();
    expect(() => assertLiveReady({ payments: undefined, legalReady: false, released: undefined, emailTransport: undefined })).not.toThrow();
    expect(() => assertLiveReady({ payments: "test", legalReady: true, released: "1", emailTransport: "capture" })).not.toThrow();
  });

  it("stops a live build with placeholders, even when released", () => {
    expect(() => assertLiveReady({ payments: "live", legalReady: false, released: undefined, emailTransport: "tem" })).toThrow(message);
    expect(() => assertLiveReady({ payments: "live", legalReady: false, released: "1", emailTransport: "tem" })).toThrow(message);
  });

  it("stops a live build with real data the owner has not released the texts for", () => {
    expect(() => assertLiveReady({ payments: "live", legalReady: true, released: undefined, emailTransport: "tem" })).toThrow(message);
    expect(() => assertLiveReady({ payments: "live", legalReady: true, released: "yes", emailTransport: "tem" })).toThrow(message);
  });

  it("stops a live build whose e-mail transport sends nothing", () => {
    // Unset and "console" only log; "capture" writes files; a typo is no transport at all.
    for (const emailTransport of [undefined, "", "console", "capture", "TEM", "smtp"]) {
      expect(() => assertLiveReady({ payments: "live", legalReady: true, released: "1", emailTransport })).toThrow(mailMessage);
    }
  });

  it("lets a live build through with real data, LEGAL_RELEASED=1 and EMAIL_TRANSPORT=tem", () => {
    expect(() => assertLiveReady({ payments: "live", legalReady: true, released: "1", emailTransport: "tem" })).not.toThrow();
  });

  it("asks at build time for the transport the sender asks for at run time", () => {
    // The gate is pure and names the transport itself; this keeps the two in step.
    expect(() => assertLiveReady({ payments: "live", legalReady: true, released: "1", emailTransport: LIVE_EMAIL_TRANSPORT })).not.toThrow();
    for (const transport of EMAIL_TRANSPORTS.filter((candidate) => candidate !== LIVE_EMAIL_TRANSPORT)) {
      expect(() => assertLiveReady({ payments: "live", legalReady: true, released: "1", emailTransport: transport })).toThrow(mailMessage);
    }
  });

  it("the company data is complete: no placeholder is left", () => {
    expect(legalReady).toBe(true);
    expect(Object.values(COMPANY).some((value) => value.includes("["))).toBe(false);
  });
});

describe("launch gate (LAUNCH=1)", () => {
  const final = { payments: undefined, legalReady: true, released: "1", emailTransport: undefined, markers: [] } as const;
  const marker = REVIEW.check;

  it("lets preview builds through with draft texts (no LAUNCH, or any other value)", () => {
    for (const launch of [undefined, "", "0", "true", "yes"]) {
      expect(() => assertLiveReady({ ...final, launch, legalReady: false, released: undefined, markers: [marker] })).not.toThrow();
    }
  });

  it("stops a launch build while a bracketed marker is left, even when released", () => {
    expect(() => assertLiveReady({ ...final, launch: "1", markers: [marker] })).toThrow(launchMessage);
    expect(() => assertLiveReady({ ...final, launch: "1", markers: [marker] })).toThrow(marker);
  });

  it("stops a launch build while the draft banner would show: not released, or no company data", () => {
    expect(() => assertLiveReady({ ...final, launch: "1", released: undefined })).toThrow(launchMessage);
    expect(() => assertLiveReady({ ...final, launch: "1", released: "yes" })).toThrow(launchMessage);
    expect(() => assertLiveReady({ ...final, launch: "1", legalReady: false })).toThrow(launchMessage);
  });

  it("lets a launch build through with final texts, and still applies the live-payments rules", () => {
    expect(() => assertLiveReady({ ...final, launch: "1" })).not.toThrow();
    expect(() => assertLiveReady({ ...final, launch: "1", payments: "live", emailTransport: "tem" })).not.toThrow();
    expect(() => assertLiveReady({ ...final, launch: "1", payments: "live", emailTransport: "console" })).toThrow(mailMessage);
  });

  it("reads the markers from the texts and the informational pages themselves when none are given", () => {
    const left = launchMarkers();
    // While a mark is in the texts, a launch build fails on its own (no list passed in).
    const launch = () => assertLiveReady({ payments: undefined, legalReady: true, released: "1", emailTransport: undefined, launch: "1" });
    if (left.length > 0) expect(launch).toThrow(launchMessage);
    else expect(launch).not.toThrow();
  });

  it("counts a legal promise on an informational page as a marker of its own (Sicherheit & Datenschutz)", () => {
    // The security page marks its legal promises until they are released: the launch gate sees them even where
    // the legal documents themselves hold no marker any more.
    expect(infoPageMarkers().length).toBeGreaterThan(0);
    expect(new Set(infoPageMarkers())).toEqual(new Set([REVIEW.check]));
    expect(launchMarkers()).toEqual(expect.arrayContaining([...reviewMarkers(legalDocs()), REVIEW.check]));
    expect(() => assertLiveReady({ ...final, launch: "1", markers: infoPageMarkers() })).toThrow(launchMessage);
  });

  it("checks the legal documents in their fullest form: every switch's passages, manual publishing's included (ADR 0098)", () => {
    const text = JSON.stringify(legalDocs());
    expect(text).toContain("Reichweitenmessung auf Creator-Seiten");
    expect(text).toContain("die zuletzt veröffentlichte Fassung Ihrer Seite");
    expect(text).toContain("sehen Besucher ihn erst, nachdem Sie veröffentlicht haben");
    expect(launchMarkers()).toEqual(expect.arrayContaining(reviewMarkers([datenschutz({ publishing: true }), agb({ publishing: true })])));
  });

  it("checks the tour dates section too, whether or not the Ticketmaster key is set (ADR 0104)", () => {
    const [, privacy, terms] = legalDocs();
    expect(privacy).toEqual(datenschutz({ statistics: true, publishing: true, tourDates: true, bookings: true }));
    expect(privacy?.some((block) => block.kind === "h2" && block.id === "ticketmaster")).toBe(true);
    expect(JSON.stringify(privacy)).toContain("spätestens zwei Tage nach dem Termin");
    expect(JSON.stringify(terms)).toContain("soweit gesetzlich zulässig");
    // The section's own mark (where Ticketmaster sits and on which basis) keeps a launch build back.
    expect(reviewMarkers(legalDocs())).toContain(REVIEW.provider);
    expect(launchMarkers()).toContain(REVIEW.provider);
    expect(() => assertLiveReady({ payments: undefined, legalReady: true, released: "1", emailTransport: undefined, launch: "1", markers: [REVIEW.provider] })).toThrow(launchMessage);
  });

  it("checks what the texts say on bookings, and every version of the contract for data processing (ADR 0142)", () => {
    const docs = legalDocs();
    for (const version of AVV_VERSIONS) {
      expect(docs, version).toContainEqual(avv(version));
      expect(docs, version).toContainEqual(bookingTerms(version));
    }
    // The Impressum, the Datenschutz, the AGB, Linkyo's own notice on withdrawal, and the one for visitors of a paid appointment.
    expect(docs).toHaveLength(5 + 2 * AVV_VERSIONS.length);
    // Neither they nor the parts on bookings hold a mark: the owner has released them.
    expect(reviewMarkers(AVV_VERSIONS.flatMap((version) => [avv(version), bookingTerms(version)]))).toEqual([]);
    expect(reviewMarkers([bookingPrivacy(true), bookingPrivacy(false)])).toEqual([]);
  });

  it("checks the notice, the form and the words beside them that a visitor of a paid appointment gets", () => {
    const notice = legalDocs().at(-1) ?? [];
    const headings = notice.flatMap((block) => (block.kind === "h2" ? [block.text] : []));
    expect(headings).toEqual(["Widerrufsbelehrung", "Muster-Widerrufsformular"]);
    const text = JSON.stringify(notice);
    for (const words of ["Vorzeitiges Erlöschen des Widerrufsrechts", "§ 312g Abs. 2 Nr. 9 BGB", "§ 312g Abs. 2 Nr. 11 BGB"]) expect(text).toContain(words);
    expect(reviewMarkers([notice])).toEqual([]);
  });

  it("finds every bracketed text in headings, paragraphs, lists and lines, once each", () => {
    const doc: LegalDoc = [
      { kind: "h2", text: "Titel [a]" },
      { kind: "p", text: "Text [b] und [a]" },
      { kind: "list", items: ["eins", "zwei [c]"] },
      { kind: "lines", lines: ["[d]", "(*) keine Klammer"] },
    ];
    expect(reviewMarkers([doc]).sort()).toEqual(["[a]", "[b]", "[c]", "[d]"]);
    expect(reviewMarkers([[{ kind: "p", text: "Fertig." }]])).toEqual([]);
  });

  it("calls the texts a draft until the data is real, released and free of markers", () => {
    expect(legalIsDraft({ legalReady: true, released: "1", markers: [] })).toBe(false);
    expect(legalIsDraft({ legalReady: true, released: "1", markers: [marker] })).toBe(true);
    expect(legalIsDraft({ legalReady: true, released: undefined, markers: [] })).toBe(true);
    expect(legalIsDraft({ legalReady: false, released: "1", markers: [] })).toBe(true);
  });
});
