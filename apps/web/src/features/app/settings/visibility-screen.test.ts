import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The screen's module reaches the localized navigation, which needs Next's router; links render plain.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, className }: { href: string; children?: ReactNode; className?: string }) => createElement("a", { href, className }, children),
  useRouter: () => ({ push: () => undefined }),
  usePathname: () => "/",
}));
const mode = vi.hoisted(() => ({ app: false }));
vi.mock("@/features/app-mode/use-app-mode", () => ({ useAppMode: () => mode.app }));

import { createTranslator, NextIntlClientProvider } from "next-intl";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { FREE_PLAN, type PlanState } from "./plan-screen";
import { creditSwitch, CreditGroup, desktopQrNoteKeys, desktopQrPreviewState, storedVisibility } from "./visibility-screen";
import { visibilityState } from "./visibility-value";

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

/**
 * "Mit Linkyo gemacht" (ADR 0121): stored only when switched off, a switch only Pro can change, and in the iPhone app a
 * note without "Pro" (ADR 0087).
 */
describe("the credit switch", () => {
  const FREE: PlanState = { status: "ready", view: FREE_PLAN };
  const PRO: PlanState = { status: "ready", view: { ...FREE_PLAN, plan: "pro", source: "stripe" } };

  it("is stored only when switched off, beside the other settings", () => {
    expect(storedVisibility({ credit: false })).toEqual({ credit: false });
    expect(storedVisibility({ credit: true })).toBeUndefined();
    expect(storedVisibility({ paused: true, credit: false, desktopQr: false })).toEqual({ paused: true, desktopQr: false, credit: false });
    expect(visibilityState({ credit: false })).toBe("public");
  });

  it("is the owner's own on Pro", () => {
    expect(creditSwitch(PRO, undefined)).toEqual({ checked: true, locked: false, note: null });
    expect(creditSwitch(PRO, false)).toEqual({ checked: false, locked: false, note: null });
  });

  it("is locked and on for Free, whatever is stored, because visitors see the credit (the server decides)", () => {
    expect(creditSwitch(FREE, undefined)).toEqual({ checked: true, locked: true, note: "free" });
    expect(creditSwitch(FREE, false)).toEqual({ checked: true, locked: true, note: "free" });
  });

  it("is locked while the plan is not known, showing what is stored, and says so when the read failed", () => {
    expect(creditSwitch({ status: "loading" }, false)).toEqual({ checked: false, locked: true, note: null });
    expect(creditSwitch({ status: "failed" }, undefined)).toEqual({ checked: true, locked: true, note: "failed" });
  });

  const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const render = (locale: "de" | "en" | "ar", plan: PlanState, app: boolean) => {
    mode.app = app;
    const messages = { de, en, ar }[locale];
    return decode(renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "Europe/Berlin",
        children: createElement(CreditGroup, { plan, stored: undefined, manual: false, onChecked: () => undefined }),
      }),
    ));
  };

  it("names Pro in a browser, with a link of its own to the plan, and never in the iPhone app", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const messages = { de, en, ar }[locale];
      const browser = render(locale, FREE, false);
      expect(browser, locale).toMatch(/\bPro\b/);
      expect(browser, locale).toContain('href="/app/settings/plan"');
      expect(browser, locale).toContain('aria-disabled="true"');
      const app = render(locale, FREE, true);
      expect(app, locale).not.toMatch(/\bPro\b/);
      expect(app, locale).toContain(messages.appMode.visibility.creditFree);
      expect(app, locale).toContain(messages.appMode.ai.plan);
      // Pro: no note, no link, and a switch that works.
      const pro = render(locale, PRO, false);
      expect(pro, locale).not.toContain('href="/app/settings/plan"');
      expect(pro, locale).not.toContain("aria-disabled");
    }
  });

  it("keeps the Latin name apart in Arabic", () => {
    expect(render("ar", FREE, false)).toContain("<bdi>Linkyo</bdi>");
    expect(render("ar", FREE, false)).toContain("<bdi>Pro</bdi>");
  });
});
