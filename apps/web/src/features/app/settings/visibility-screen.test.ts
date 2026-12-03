import { describe, expect, it, vi } from "vitest";

// The screen's module reaches the localized navigation, which needs Next's router; this test reads its pure helpers.
vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));

import { createTranslator } from "next-intl";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { desktopQrNoteKeys, desktopQrPreviewState, storedVisibility, visibilityState } from "./visibility-screen";

/**
 * Settings › Sichtbarkeit stores only what differs from the default (spec §4.2): the page document carries nothing for
 * a page at its defaults, and the QR code on computers (ADR 0101), on by default, is stored only when switched off.
 */
describe("storedVisibility", () => {
  it("stores the QR code on computers only when it is switched off", () => {
    expect(storedVisibility({ desktopQr: false })).toEqual({ desktopQr: false });
    expect(storedVisibility({ desktopQr: true })).toBeUndefined();
    expect(storedVisibility({ desktopQr: undefined })).toBeUndefined();
    expect(storedVisibility({})).toBeUndefined();
  });

  it("keeps it beside the other settings", () => {
    expect(storedVisibility({ paused: true, desktopQr: false })).toEqual({ paused: true, desktopQr: false });
    expect(storedVisibility({ paused: true, desktopQr: true })).toEqual({ paused: true });
    expect(storedVisibility({ paused: false, search: false, title: " Mila ", description: "  ", desktopQr: false })).toEqual({ search: false, title: "Mila", desktopQr: false });
    // Switched on again: the key goes, and with it the whole object once everything is the default.
    expect(storedVisibility({ ...storedVisibility({ search: false, desktopQr: false }), search: true, desktopQr: true })).toBeUndefined();
  });

  it("writes JSON that reads back the same", () => {
    const stored = storedVisibility({ paused: true, desktopQr: false });
    expect(JSON.parse(JSON.stringify(stored))).toEqual({ paused: true, desktopQr: false });
  });

  it("leaves the Settings row's state to the pause and the search engines: the QR code is not a visibility state", () => {
    expect(visibilityState({ desktopQr: false })).toBe("public");
    expect(visibilityState({ paused: true, desktopQr: false })).toBe("paused");
    expect(visibilityState({ search: false, desktopQr: false })).toBe("hidden");
  });
});

/**
 * The "Auf Computern" group (ADR 0101): its footer under manual publishing (ADR 0098), where the switch is a live
 * setting that never waits for "Veröffentlichen", and its preview while the page is paused.
 */
describe("the QR code on computers in the pane", () => {
  const FITS = ["column", "work", "full"] as const;

  it("says where the box stands, and under manual publishing that the switch applies at once", () => {
    for (const fit of FITS) {
      expect(desktopQrNoteKeys({ demo: false, paused: false, manual: false, fit })).toEqual([`desktopQrNote.${fit}`]);
      expect(desktopQrNoteKeys({ demo: false, paused: false, manual: true, fit })).toEqual([`desktopQrNote.${fit}`, "desktopQrNote.manual"]);
    }
  });

  it("puts the pause first, and the demo's note alone (a demo account has no public page, as the page group says)", () => {
    expect(desktopQrNoteKeys({ demo: false, paused: true, manual: false, fit: "column" })).toEqual(["desktopQrNote.paused"]);
    expect(desktopQrNoteKeys({ demo: false, paused: true, manual: true, fit: "work" })).toEqual(["desktopQrNote.paused", "desktopQrNote.manual"]);
    for (const paused of [false, true]) for (const manual of [false, true]) expect(desktopQrNoteKeys({ demo: true, paused, manual, fit: "full" })).toEqual(["desktopQrNote.demo"]);
  });

  it("reads as sentences in every language", () => {
    for (const [locale, messages] of [["de", de], ["en", en], ["ar", ar]] as const) {
      const t = createTranslator({ locale, messages, namespace: "app.visibility" });
      for (const key of desktopQrNoteKeys({ demo: false, paused: true, manual: true, fit: "work" })) expect(t(key), `${locale} ${key}`).toMatch(/\.$/);
      expect(t("previewDesktopQrPaused"), locale).not.toBe(t("previewDesktopQrOff"));
    }
  });

  it("previews the box only while visitors on a computer get it: not switched off, and not while the page is paused", () => {
    expect(desktopQrPreviewState({ desktopQr: true, paused: false })).toBe("drawn");
    expect(desktopQrPreviewState({ desktopQr: true, paused: true })).toBe("paused");
    expect(desktopQrPreviewState({ desktopQr: false, paused: false })).toBe("off");
    expect(desktopQrPreviewState({ desktopQr: false, paused: true })).toBe("off");
  });
});
