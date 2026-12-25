import { describe, expect, it } from "vitest";

import { EMAIL_TRANSPORTS, LIVE_EMAIL_TRANSPORT } from "@/features/email/send";

import { COMPANY, legalReady } from "./company";
import { infoPageMarkers } from "../marketing/pages/review";

import { assertLiveReady, launchMarkers, legalDocs, legalIsDraft, reviewMarkers } from "./live-guard";
import { agb, datenschutz, REVIEW, type LegalDoc } from "./texts";

const message = "NEXT_PUBLIC_PAYMENTS=live needs the real company data and LEGAL_REVIEWED=1";
const mailMessage = "NEXT_PUBLIC_PAYMENTS=live needs EMAIL_TRANSPORT=tem: contract e-mails must really go out";
const launchMessage = "LAUNCH=1 needs final legal texts";

describe("live payments gate", () => {
  it("lets test and demo builds through with placeholders and without an e-mail transport", () => {
    expect(() => assertLiveReady({ payments: "test", legalReady: false, reviewed: undefined, emailTransport: undefined })).not.toThrow();
    expect(() => assertLiveReady({ payments: undefined, legalReady: false, reviewed: undefined, emailTransport: undefined })).not.toThrow();
    expect(() => assertLiveReady({ payments: "test", legalReady: true, reviewed: "1", emailTransport: "capture" })).not.toThrow();
  });

  it("stops a live build with placeholders, even when reviewed", () => {
    expect(() => assertLiveReady({ payments: "live", legalReady: false, reviewed: undefined, emailTransport: "tem" })).toThrow(message);
    expect(() => assertLiveReady({ payments: "live", legalReady: false, reviewed: "1", emailTransport: "tem" })).toThrow(message);
  });

  it("stops a live build with real data but no lawyer's review", () => {
    expect(() => assertLiveReady({ payments: "live", legalReady: true, reviewed: undefined, emailTransport: "tem" })).toThrow(message);
    expect(() => assertLiveReady({ payments: "live", legalReady: true, reviewed: "yes", emailTransport: "tem" })).toThrow(message);
  });

  it("stops a live build whose e-mail transport sends nothing", () => {
    // Unset and "console" only log; "capture" writes files; a typo is no transport at all.
    for (const emailTransport of [undefined, "", "console", "capture", "TEM", "smtp"]) {
      expect(() => assertLiveReady({ payments: "live", legalReady: true, reviewed: "1", emailTransport })).toThrow(mailMessage);
    }
  });

  it("lets a live build through with real data, LEGAL_REVIEWED=1 and EMAIL_TRANSPORT=tem", () => {
    expect(() => assertLiveReady({ payments: "live", legalReady: true, reviewed: "1", emailTransport: "tem" })).not.toThrow();
  });

  it("asks at build time for the transport the sender asks for at run time", () => {
    // The gate is pure and names the transport itself; this keeps the two in step.
    expect(() => assertLiveReady({ payments: "live", legalReady: true, reviewed: "1", emailTransport: LIVE_EMAIL_TRANSPORT })).not.toThrow();
    for (const transport of EMAIL_TRANSPORTS.filter((candidate) => candidate !== LIVE_EMAIL_TRANSPORT)) {
      expect(() => assertLiveReady({ payments: "live", legalReady: true, reviewed: "1", emailTransport: transport })).toThrow(mailMessage);
    }
  });

  it("the company data is complete: no placeholder is left", () => {
    expect(legalReady).toBe(true);
    expect(Object.values(COMPANY).some((value) => value.includes("["))).toBe(false);
  });
});

describe("launch gate (LAUNCH=1)", () => {
  const final = { payments: undefined, legalReady: true, reviewed: "1", emailTransport: undefined, markers: [] } as const;
  const marker = REVIEW.check;

  it("lets preview builds through with draft texts (no LAUNCH, or any other value)", () => {
    for (const launch of [undefined, "", "0", "true", "yes"]) {
      expect(() => assertLiveReady({ ...final, launch, legalReady: false, reviewed: undefined, markers: [marker] })).not.toThrow();
    }
  });

  it("stops a launch build while a bracketed marker is left, even when reviewed", () => {
    expect(() => assertLiveReady({ ...final, launch: "1", markers: [marker] })).toThrow(launchMessage);
    expect(() => assertLiveReady({ ...final, launch: "1", markers: [marker] })).toThrow(marker);
  });

  it("stops a launch build while the draft banner would show: no lawyer's review or no company data", () => {
    expect(() => assertLiveReady({ ...final, launch: "1", reviewed: undefined })).toThrow(launchMessage);
    expect(() => assertLiveReady({ ...final, launch: "1", reviewed: "yes" })).toThrow(launchMessage);
    expect(() => assertLiveReady({ ...final, launch: "1", legalReady: false })).toThrow(launchMessage);
  });

  it("lets a launch build through with final texts, and still applies the live-payments rules", () => {
    expect(() => assertLiveReady({ ...final, launch: "1" })).not.toThrow();
    expect(() => assertLiveReady({ ...final, launch: "1", payments: "live", emailTransport: "tem" })).not.toThrow();
    expect(() => assertLiveReady({ ...final, launch: "1", payments: "live", emailTransport: "console" })).toThrow(mailMessage);
  });

  it("reads the markers from the texts and the informational pages themselves when none are given", () => {
    const left = launchMarkers();
    // While the lawyer's notes are in the texts, a launch build fails on its own (no list passed in).
    const launch = () => assertLiveReady({ payments: undefined, legalReady: true, reviewed: "1", emailTransport: undefined, launch: "1" });
    if (left.length > 0) expect(launch).toThrow(launchMessage);
    else expect(launch).not.toThrow();
  });

  it("counts a legal promise on an informational page as a marker of its own (Sicherheit & Datenschutz)", () => {
    // The security page marks its legal promises for the lawyer: the launch gate sees them even where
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
    expect(privacy).toEqual(datenschutz({ statistics: true, publishing: true, tourDates: true, fans: true, domains: true, assistants: true }));
    expect(privacy?.some((block) => block.kind === "h2" && block.id === "ticketmaster")).toBe(true);
    expect(JSON.stringify(privacy)).toContain("spätestens zwei Tage nach dem Termin");
    expect(JSON.stringify(terms)).toContain("soweit gesetzlich zulässig");
    // The section's own note for the lawyer (where Ticketmaster sits and on which basis) keeps a launch build back.
    expect(reviewMarkers(legalDocs())).toContain(REVIEW.provider);
    expect(launchMarkers()).toContain(REVIEW.provider);
    expect(() => assertLiveReady({ payments: undefined, legalReady: true, reviewed: "1", emailTransport: undefined, launch: "1", markers: [REVIEW.provider] })).toThrow(launchMessage);
  });

  it("checks the fan list's section and the AGB's annex on processing too, whether or not the fan list runs (ADR 0122)", () => {
    const [, privacy, terms] = legalDocs();
    expect(privacy?.some((block) => block.kind === "h2" && block.id === "fan-list")).toBe(true);
    expect(terms?.some((block) => block.kind === "h2" && block.id === "avv")).toBe(true);
    expect(JSON.stringify(privacy)).toContain("Linkyo führt die Liste in seinem Auftrag");
  });

  it("checks the own-domain section too, whether or not the Vercel token is set (ADR 0125)", () => {
    const [, privacy] = legalDocs();
    expect(privacy?.some((block) => block.kind === "h2" && block.id === "eigene-domain")).toBe(true);
    expect(JSON.stringify(privacy)).toContain("Eigene Domain: bis Sie sie entfernen oder Ihr Konto löschen");
    expect(launchMarkers()).toContain(REVIEW.check);
  });

  it("checks the AI assistants section too, whether or not LINKYO_MCP is on (ADR 0126)", () => {
    const [, privacy] = legalDocs();
    expect(privacy?.some((block) => block.kind === "h2" && block.id === "ki-assistenten")).toBe(true);
    expect(JSON.stringify(privacy)).toContain("Model Context Protocol (MCP)");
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

  it("calls the texts a draft until the data is real, reviewed and free of markers", () => {
    expect(legalIsDraft({ legalReady: true, reviewed: "1", markers: [] })).toBe(false);
    expect(legalIsDraft({ legalReady: true, reviewed: "1", markers: [marker] })).toBe(true);
    expect(legalIsDraft({ legalReady: true, reviewed: undefined, markers: [] })).toBe(true);
    expect(legalIsDraft({ legalReady: false, reviewed: "1", markers: [] })).toBe(true);
  });
});
