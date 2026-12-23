import type { Block, BlockOf, MediaKit, Profile } from "@linkyo/blocks";
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clientMessages } from "@/i18n/client-messages";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { kitButtons, kitLive } from "./kit-live";
import { kitWords, type KitMessages } from "./kit-messages";
import { KitMessagesContext } from "./kit-words";

/*
 * The status, address and "On your page" groups (ADR 0095) as a real account sees them: "Public" and the ways to hand
 * the kit out only while brands can open it (switched on, the page not paused, the kit not hidden by the team), a
 * note for a paused page, and the page's words marked with the page's language.
 */

// The app's localized navigation needs Next's router, which Node alone does not have; links render plain.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/app/media-kit",
}));
const site = vi.hoisted((): { value: unknown } => ({ value: null }));
vi.mock("../site-context", async (importOriginal) => ({ ...(await importOriginal<object>()), useSite: () => site.value }));
vi.mock("@/features/account/store", async (importOriginal) => ({ ...(await importOriginal<object>()), accountStore: { demo: false } }));

const { KitAddressGroup, KitOnPageGroup, KitStatusGroup } = await import("./status-panel");
const { KitOverview } = await import("./overview");

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar } as unknown as Record<Locale, AbstractIntlMessages>;
const KIT_MESSAGES: KitMessages = { de: kitWords(MESSAGES.de), en: kitWords(MESSAGES.en), ar: kitWords(MESSAGES.ar) };
const NOW = new Date("2026-12-02T12:00:00Z");
const URL = "https://linkyo.app/mila/media-kit";

const READY: MediaKit = {
  on: true,
  email: "hello@mila-aurel.example",
  reachAsOf: "2026-11-30",
  reach: [{ id: "r1", platform: "instagram", handle: "@mila.aurel", url: "https://www.instagram.com/mila.aurel/", metric: "followers", value: 128_400 }],
};

const errors: unknown[] = [];
beforeEach(() => {
  errors.length = 0;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** One of the groups for the account "mila", under a dashboard in `dashboard` and a page in `profile.locale`. */
function render(groups: ReactNode[], { dashboard = "en", profile = {}, blocks = [] }: { dashboard?: Locale; profile?: Partial<Profile>; blocks?: Block[] } = {}): string {
  site.value = {
    account: { username: "mila" },
    site: { legal: { name: "", address: "", email: "", phone: "" } },
    doc: { profile: { username: "mila", displayName: "Mila Aurel", locale: "en", ...profile }, blocks, sizes: {}, theme: { template: "atelier" } },
    dispatch: () => undefined,
    latest: () => undefined,
    announce: () => undefined,
  };
  // Apostrophes and quotes as the messages write them ("isn't").
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: dashboard,
      messages: clientMessages(MESSAGES[dashboard], "app"),
      timeZone: "Europe/Berlin",
      now: NOW,
      onError: (error: unknown) => errors.push(error),
      children: createElement(TooltipProvider, { children: createElement(KitMessagesContext.Provider, { value: KIT_MESSAGES }, createElement(Fragment, null, ...groups)) }),
    }),
  )
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"');
}

const status = (hidden = false) => createElement(KitStatusGroup, { hidden, onUpdateNumbers: () => undefined });
const address = (hidden = false) => createElement(KitAddressGroup, { hidden });
const state = (html: string) => /data-kit-state[^>]*>.*?<\/span>([^<]*)<\/span>/.exec(html)?.[1];
const button = (id: string, visible = true, url = URL): BlockOf<"link"> => ({ id, type: "link", visible, highlight: false, title: "Media kit", url });

describe("whether brands can open the kit (ADR 0095)", () => {
  it("is the public routes' rule and the team's decision", () => {
    expect(kitLive({ mediaKit: { on: true } }, false)).toBe(true);
    expect(kitLive({ mediaKit: { on: true }, visibility: { paused: true } }, false)).toBe(false);
    expect(kitLive({ mediaKit: { on: true } }, true)).toBe(false);
    expect(kitLive({ mediaKit: {} }, false)).toBe(false);
    expect(kitLive({}, false)).toBe(false);
  });

  it("finds the page's buttons to the kit, shown and switched off", () => {
    const blocks: Block[] = [button("a"), button("b", true, "https://example.com"), button("c", false)];
    const found = kitButtons(blocks, URL);
    expect(found.shown.map((block) => block.id)).toEqual(["a"]);
    expect(found.hidden.map((block) => block.id)).toEqual(["c"]);
    expect(kitButtons([], URL)).toEqual({ shown: [], hidden: [] });
  });
});

describe("the status and the address, for a real account (ADR 0095)", () => {
  it("calls a kit brands can open public and hands out its address", () => {
    const html = render([status(), address()], { profile: { mediaKit: READY } });
    expect(state(html)).toBe(en.app.mediaKit.status.public);
    expect(html).toContain(en.app.mediaKit.status.switchHintOn);
    expect(html).toContain(`aria-label="${en.app.share.copy}"`);
    expect(html).toContain(en.app.mediaKit.status.share);
    expect(html).toContain(en.app.share.qr);
    expect(html).toContain(en.app.newTab);
    expect(html).not.toContain("data-kit-paused");
    expect(errors).toEqual([]);
  });

  it("on a paused page: switched on, not public, a note leading to Visibility, and nothing that hands the address out", () => {
    const html = render([status(), address()], { profile: { mediaKit: READY, visibility: { paused: true } } });
    expect(state(html)).toBe(en.app.mediaKit.status.on);
    expect(html).not.toContain(`>${en.app.mediaKit.status.public}<`);
    expect(html).toContain("data-kit-paused");
    expect(html).toContain(en.app.mediaKit.status.paused);
    expect(html).toContain('href="/app/settings/visibility"');
    expect(html).toContain(en.app.mediaKit.status.switchHintBlocked);
    expect(html).not.toContain(en.app.mediaKit.status.switchHintOn);
    // The address is shown, never handed out: no Copy, no Share, no QR code, no new tab.
    expect(html).toContain("linkyo.app/mila/media-kit");
    expect(html).not.toContain(`aria-label="${en.app.share.copy}"`);
    expect(html).not.toContain(`>${en.app.mediaKit.status.share}<`);
    expect(html).not.toContain(en.app.share.qr);
    expect(html).not.toContain(en.app.newTab);
    expect(errors).toEqual([]);
  });

  it("hidden by the team: the team's note, switched on but not public, and no Copy", () => {
    const html = render([status(true), address(true)], { profile: { mediaKit: READY } });
    expect(state(html)).toBe(en.app.mediaKit.status.on);
    expect(html).toContain(en.app.mediaKit.status.hidden);
    expect(html).not.toContain("data-kit-paused");
    expect(html).not.toContain(`aria-label="${en.app.share.copy}"`);
    expect(errors).toEqual([]);
  });

  it("switched off: Off, and the address is not handed out", () => {
    const html = render([status(), address()], { profile: { mediaKit: { ...READY, on: undefined } } });
    expect(state(html)).toBe(en.app.mediaKit.status.off);
    expect(html).not.toContain(`aria-label="${en.app.share.copy}"`);
  });
});

describe("before the kit can be switched on (ADR 0095, design pass)", () => {
  it("says under the switch what it still waits for, before a tap has to", () => {
    const both = render([status()], { profile: { mediaKit: {} } });
    expect(state(both)).toBe(en.app.mediaKit.status.off);
    expect(both).toContain("Off. To switch it on, add a business e-mail and an account with its number.");
    const reachOnly = render([status()], { profile: { mediaKit: { email: READY.email } } });
    expect(reachOnly).toContain("Off. To switch it on, add an account with its number.");
    const emailOnly = render([status()], { profile: { mediaKit: { reach: READY.reach, reachAsOf: READY.reachAsOf } } });
    expect(emailOnly).toContain("Off. To switch it on, add a business e-mail.");
    // Ready but off: what "off" means instead.
    expect(render([status()], { profile: { mediaKit: { ...READY, on: undefined } } })).toContain(en.app.mediaKit.status.switchHint);
    for (const dashboard of ["de", "ar"] as const) render([status()], { dashboard, profile: { mediaKit: {} } });
    expect(errors).toEqual([]);
  });
});

describe("the kit on the page (ADR 0095)", () => {
  const onPage = (hidden = false) => createElement(KitOnPageGroup, { hidden });

  it("offers a button while the kit can be opened and nothing on the page leads to it", () => {
    expect(render([onPage()], { profile: { mediaKit: READY } })).toContain(en.app.mediaKit.status.addButton);
    // Already there, or the kit off or hidden: not offered.
    expect(render([onPage()], { profile: { mediaKit: READY }, blocks: [button("a")] })).not.toContain(en.app.mediaKit.status.addButton);
    expect(render([onPage()], { profile: { mediaKit: { ...READY, on: undefined } } })).not.toContain(en.app.mediaKit.status.addButton);
    expect(render([onPage(true)], { profile: { mediaKit: READY } })).not.toContain(en.app.mediaKit.status.addButton);
    // A button switched off on the page: offered again (it is shown again, never added twice).
    expect(render([onPage()], { profile: { mediaKit: READY }, blocks: [button("a", false)] })).toContain(en.app.mediaKit.status.addButton);
  });

  it("says when a button visitors see leads nowhere, with a way to hide it", () => {
    const off = render([onPage()], { profile: { mediaKit: { ...READY, on: undefined } }, blocks: [button("a")] });
    expect(off).toContain("data-kit-dead-button");
    expect(off).toContain(en.app.mediaKit.status.buttonDead);
    expect(off).toContain(en.app.mediaKit.status.hideButton);
    expect(render([onPage(true)], { profile: { mediaKit: READY }, blocks: [button("a")] })).toContain("data-kit-dead-button");
    // Open, or the button already switched off: no note.
    expect(render([onPage()], { profile: { mediaKit: READY }, blocks: [button("a")] })).not.toContain("data-kit-dead-button");
    expect(render([onPage()], { profile: { mediaKit: { ...READY, on: undefined } }, blocks: [button("a", false)] })).not.toContain("data-kit-dead-button");
  });

  it("marks the page's words with the page's language inside the dashboard's sentence (WCAG 3.1.2)", () => {
    const html = render([onPage()], { dashboard: "de", profile: { locale: "ar", mediaKit: READY } });
    expect(html).toContain(`<span lang="ar" dir="rtl">${ar.mediaKit.footerLink}</span>`);
    expect(html).toContain(`<span lang="ar" dir="rtl">${ar.mediaKit.label}</span>`);
    expect(html).toContain("„");
    expect(errors).toEqual([]);
  });
});

describe("the footer link's switch (D5)", () => {
  const group = createElement(KitOnPageGroup, { hidden: false });
  const footerSwitch = (html: string) => /<button[^>]*id="kit-footer-link"[^>]*>/.exec(html)?.[0] ?? "";

  it("waits while the kit is off: the choice shows, a press does nothing, and the line says when the link appears", () => {
    for (const [dashboard, messages] of [["de", de], ["en", en], ["ar", ar]] as const) {
      const html = render([group], { dashboard, profile: { mediaKit: { ...READY, on: undefined } } });
      expect(footerSwitch(html)).toContain('aria-disabled="true"');
      expect(footerSwitch(html)).toContain('aria-checked="true"');
      // Focus stays on it, and nothing says that it is loading.
      expect(footerSwitch(html)).not.toMatch(/ disabled="|aria-busy/);
      expect(html).toContain(messages.app.mediaKit.status.footerLinkOff);
    }
    expect(errors).toEqual([]);
  });

  it("works once the kit is on, and names the link it adds", () => {
    const html = render([group], { profile: { mediaKit: { ...READY, footerLink: false } } });
    expect(footerSwitch(html)).not.toContain("aria-disabled");
    expect(footerSwitch(html)).toContain('aria-checked="false"');
    expect(html).not.toContain(en.app.mediaKit.status.footerLinkOff);
    expect(html).toContain(en.mediaKit.footerLink);
  });
});

describe("the overview on phones (D5)", () => {
  const done = { intro: true, reach: true, audience: false, collabs: false, work: true, offer: false, contact: true };
  const rows = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((match) => (match[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

  it("lists the eight parts in the section panel's order, each done or still open in words", () => {
    for (const [dashboard, messages] of [["de", de], ["en", en], ["ar", ar]] as const) {
      const k = messages.app.mediaKit;
      const html = render([createElement(KitOverview, { done, hidden: false, onOpen: () => undefined })], { dashboard, profile: { mediaKit: READY } });
      expect(html).toContain(k.overview.title);
      expect(rows(html)).toEqual([
        `${k.sections.status} ${k.status.public}`,
        ...(["intro", "reach", "audience", "collabs", "work", "offer", "contact"] as const).map((part) => `${k.sections[part]} ${done[part] ? k.checklist.done : k.checklist.todo}`),
      ]);
    }
    expect(errors).toEqual([]);
  });

  it("gives the status as the group under it does, and marks only the group's own badge", () => {
    const html = render([createElement(KitOverview, { done, hidden: true, onOpen: () => undefined }), status(true)], { profile: { mediaKit: READY } });
    expect(rows(html)[0]).toBe(`${en.app.mediaKit.sections.status} ${en.app.mediaKit.status.on}`);
    expect(html.match(/data-kit-state/g)).toHaveLength(1);
  });
});

describe("the page's words in the dashboard's messages", () => {
  it("carry the <page> tag in every language", () => {
    for (const messages of [de, en, ar]) {
      const k = messages.app.mediaKit;
      for (const text of [k.status.footerLinkHint, k.status.addButtonHint, k.contact.subject, k.reach.valueHint, k.offer.amountHint]) expect(text).toMatch(/<page>\{\w+\}<\/page>/);
    }
  });
});
