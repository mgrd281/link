import { describe, expect, it, vi } from "vitest";

// The screen's module reaches the localized navigation, which needs Next's router; this test reads its pure helpers.
vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));

import { storedVisibility, visibilityState } from "./visibility-screen";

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
