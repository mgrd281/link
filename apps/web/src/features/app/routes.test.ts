import { describe, expect, it } from "vitest";

import { articleListed, HELP_ARTICLES, helpHref, isHelpSlug } from "@/features/help/articles";
import { bookingsEnabled, manualPublishingEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import {
  BOOKINGS_HREF,
  BOOKINGS_PANES,
  bookingsPaneHref,
  DESIGN_TABS,
  designTabFrom,
  hasSectionPanel,
  HELP_REQUIRES,
  HELP_SWITCHES,
  helpFor,
  helpLink,
  INVITE_HREF,
  isGrownPath,
  isReturnPath,
  isSettingsPath,
  markedTab,
  MEDIA_KIT_HREF,
  NAV_ANCHORS,
  routeInfo,
  SECTION_HREF,
  SETTINGS_HREF,
  SETTINGS_PANES,
  settingsPanes,
  TAB_HREF,
  TABS,
  WORK_HREF,
} from "./routes";

describe("dashboard routes", () => {
  it("keeps every existing place as it was, now with its section", () => {
    expect(routeInfo("/app")).toEqual({ title: "nav.home", tab: "home", parent: null, section: "home" });
    expect(routeInfo("/app/editor")).toEqual({ title: "nav.page", tab: "page", parent: null, section: "page" });
    expect(routeInfo("/app/design")).toEqual({ title: "nav.design", tab: "design", parent: null, section: "design" });
    expect(routeInfo("/app/analytics")).toEqual({ title: "nav.analytics", tab: "analytics", parent: null, section: "analytics" });
    expect(routeInfo("/app/settings")).toEqual({ title: "nav.settings", tab: null, parent: "origin", section: "settings" });
    expect(routeInfo("/app/settings/account")).toEqual({ title: "settings.panes.account", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(routeInfo("/app/settings/address")).toEqual({ title: "settings.panes.address", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(routeInfo("/app/settings/legal")).toEqual({ title: "settings.panes.legal", tab: null, parent: SETTINGS_HREF, section: "settings" });
  });

  it("names the screens that take the content width on laptops (Screen `grow`)", () => {
    // Page, Arbeiten, Design, Settings and its panes start at Home's edge; the loading frame reads this
    // list. Settings and the form panes stand in two columns there (leftover 1: no dead band at 1920).
    for (const path of ["/app/editor", "/app/work", "/app/design", "/app/settings", "/app/settings/plan", "/app/settings/account", "/app/settings/address", "/app/settings/legal", "/app/settings/visibility", "/app/settings/domain"]) {
      expect(isGrownPath(path), path).toBe(true);
      expect(isGrownPath(`${path}/`), `${path}/`).toBe(true);
      // A place of its own, not the fallback an unknown path gets (Start).
      expect(routeInfo(path).title, path).not.toBe("nav.home");
    }
    // The media kit's editor grows too (ADR 0095): its groups and the kit's preview beside them.
    expect(isGrownPath(MEDIA_KIT_HREF)).toBe(true);
    expect(isGrownPath(`${MEDIA_KIT_HREF}/`)).toBe(true);
    // Home, Invite and Stats are `wide` already.
    for (const path of ["/app", "/app/invite", "/app/analytics"]) expect(isGrownPath(path), path).toBe(false);
  });

  it("pushes the fan list over the tab it came from, under the Page place (ADR 0122)", () => {
    expect(routeInfo("/app/fans")).toEqual({ title: "nav.fans", tab: null, parent: "origin", section: "page" });
    expect(routeInfo("/app/fans/")).toEqual(routeInfo("/app/fans"));
    expect(markedTab("/app/fans")).toBeNull();
    expect(isReturnPath("/app/fans")).toBe(true);
    // Page has no section panel, so no part of another screen is listed beside the list.
    expect(hasSectionPanel("page", true)).toBe(false);
    for (const locale of [de, en, ar]) expect(locale.app.nav.fans.length).toBeGreaterThan(0);
  });

  it("pushes the page's languages over the tab they came from, under the Page place, at the content width (ADR 0124)", () => {
    expect(routeInfo("/app/languages")).toEqual({ title: "nav.languages", tab: null, parent: "origin", section: "page" });
    expect(routeInfo("/app/languages/")).toEqual(routeInfo("/app/languages"));
    expect(markedTab("/app/languages")).toBeNull();
    expect(isReturnPath("/app/languages")).toBe(true);
    expect(isGrownPath("/app/languages")).toBe(true);
    for (const locale of [de, en, ar]) expect(locale.app.nav.languages.length).toBeGreaterThan(0);
  });

  it("pushes the Visibility pane over Settings, titled by its own message", () => {
    expect(routeInfo("/app/settings/visibility")).toEqual({ title: "settings.panes.visibility", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(markedTab("/app/settings/visibility")).toBeNull();
    expect(isReturnPath("/app/settings/visibility")).toBe(true);
    // One order for the section panel, the palette and the list on the screen: what is about the page, then the account.
    expect(SETTINGS_PANES).toEqual(["plan", "address", "domain", "legal", "visibility", "publishing", "versions", "assistants", "account"]);
    for (const locale of [de, en, ar]) for (const pane of SETTINGS_PANES) expect(locale.app.settings.panes[pane].length, pane).toBeGreaterThan(0);
  });

  it("pushes the Publishing pane over Settings, and lists it only where changes can be published by hand (ADR 0098)", () => {
    expect(routeInfo("/app/settings/publishing")).toEqual({ title: "settings.panes.publishing", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(routeInfo("/app/settings/publishing/")).toEqual(routeInfo("/app/settings/publishing"));
    expect(markedTab("/app/settings/publishing")).toBeNull();
    expect(isReturnPath("/app/settings/publishing")).toBe(true);
    // One switch and its explanation: the pane keeps the reading width.
    expect(isGrownPath("/app/settings/publishing")).toBe(false);
    expect(settingsPanes(true)).toEqual(SETTINGS_PANES);
    expect(settingsPanes(false)).toEqual(["plan", "address", "domain", "legal", "visibility", "versions", "assistants", "account"]);
  });

  it("pushes the Versions pane over Settings, titled by its own message, with the room of the other panes (ADR 0120)", () => {
    expect(routeInfo("/app/settings/versions")).toEqual({ title: "settings.panes.versions", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(markedTab("/app/settings/versions")).toBeNull();
    expect(isReturnPath("/app/settings/versions")).toBe(true);
    expect(isGrownPath("/app/settings/versions")).toBe(true);
    for (const locale of [de, en, ar]) expect(locale.app.settings.panes.versions.length).toBeGreaterThan(0);
  });

  it("pushes the custom-domain pane over Settings (ADR 0125), titled by its own message", () => {
    expect(routeInfo("/app/settings/domain")).toEqual({ title: "settings.panes.domain", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(markedTab("/app/settings/domain")).toBeNull();
    expect(isReturnPath("/app/settings/domain")).toBe(true);
    expect(isGrownPath("/app/settings/domain")).toBe(true);
  });

  it("pushes the AI assistants pane over Settings, titled by its own message, with the room of the other panes (ADR 0126)", () => {
    expect(routeInfo("/app/settings/assistants")).toEqual({ title: "settings.panes.assistants", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(markedTab("/app/settings/assistants")).toBeNull();
    expect(isReturnPath("/app/settings/assistants")).toBe(true);
    expect(isGrownPath("/app/settings/assistants")).toBe(true);
    for (const locale of [de, en, ar]) {
      expect(locale.app.settings.panes.assistants.length).toBeGreaterThan(0);
      expect(locale.app.settings.rows.assistants.length).toBeGreaterThan(0);
      expect(locale.app.palette.words.assistants.length).toBeGreaterThan(0);
    }
  });

  it("pushes the Plan pane over Settings, titled by its own message", () => {
    expect(routeInfo("/app/settings/plan")).toEqual({ title: "settings.panes.plan", tab: null, parent: SETTINGS_HREF, section: "settings" });
    expect(routeInfo("/app/settings/plan/")).toEqual(routeInfo("/app/settings/plan"));
    expect(markedTab("/app/settings/plan")).toBeNull();
    expect(isReturnPath("/app/settings/plan")).toBe(true);
    for (const locale of [de, en, ar]) expect(locale.app.settings.panes.plan.length).toBeGreaterThan(0);
  });

  it("shows Arbeiten as a view of the Page tab: Page stays marked, nothing to go back to", () => {
    expect(WORK_HREF).toBe("/app/work");
    expect(routeInfo("/app/work")).toEqual({ title: "nav.work", tab: "page", parent: null, section: "page" });
    expect(routeInfo("/app/work/")).toEqual(routeInfo("/app/work"));
    expect(markedTab("/app/work")).toBe("page");
    expect(isReturnPath("/app/work")).toBe(true);
    // The tab's own address stays the content list.
    expect(TAB_HREF.page).toBe("/app/editor");
  });

  it("pushes Invite over Settings in its own section", () => {
    expect(INVITE_HREF).toBe("/app/invite");
    expect(routeInfo("/app/invite")).toEqual({ title: "invite.title", tab: null, parent: "/app/settings", section: "invite" });
    expect(routeInfo("/app/invite/")).toEqual(routeInfo("/app/invite"));
  });

  it("pushes the media kit over the tab it was opened from, in its own rail place (ADR 0095)", () => {
    expect(MEDIA_KIT_HREF).toBe("/app/media-kit");
    expect(routeInfo("/app/media-kit")).toEqual({ title: "nav.mediaKit", tab: null, parent: "origin", section: "mediaKit" });
    expect(routeInfo("/app/media-kit/")).toEqual(routeInfo("/app/media-kit"));
    // A pushed screen: no tab is marked, wherever it was opened from; back leads to that tab.
    expect(markedTab("/app/media-kit")).toBeNull();
    expect(markedTab("/app/media-kit", "home")).toBe("home");
    // "Done" on the owner's full view may return here; the full view itself is never a return path.
    expect(isReturnPath("/app/media-kit")).toBe(true);
    expect(isReturnPath("/app/preview/media-kit")).toBe(false);
    for (const locale of [de, en, ar]) {
      expect(locale.app.nav.mediaKit.length).toBeGreaterThan(0);
      expect(locale.app.meta.mediaKit).toBe(locale.app.nav.mediaKit);
    }
  });

  it("pushes Buchungen over the tab it was opened from, its four panes one place (ADR 0110 §14)", () => {
    expect(BOOKINGS_HREF).toBe("/app/bookings");
    expect(BOOKINGS_PANES).toEqual(["overview", "services", "hours", "options"]);
    expect(BOOKINGS_PANES.map(bookingsPaneHref)).toEqual(["/app/bookings", "/app/bookings/services", "/app/bookings/hours", "/app/bookings/options"]);
    for (const pane of BOOKINGS_PANES) {
      const path = bookingsPaneHref(pane);
      // Every pane says "Buchungen" in the bar and goes back to the tab it was opened from.
      expect(routeInfo(path, true), path).toEqual({ title: "nav.bookings", tab: null, parent: "origin", section: "bookings" });
      expect(routeInfo(`${path}/`, true), `${path}/`).toEqual(routeInfo(path, true));
      // Off until live: without the flag the addresses are no place of the dashboard.
      expect(routeInfo(path, false), path).toEqual(routeInfo("/app"));
      // The agenda, the week and the lists take the width, only with bookings on.
      expect(isGrownPath(path, true), path).toBe(true);
      expect(isGrownPath(path, false), path).toBe(false);
      // Its help article, only where the build has bookings and real accounts (the demo's help has no booking article).
      const article = { overview: "buchungen-aendern", services: "buchungen-einrichten", hours: "buchungszeiten", options: "buchungen-einrichten" }[pane];
      expect(helpFor(path), path).toBe(supabaseEnabled && bookingsEnabled ? article : undefined);
      expect(helpFor(path, { bookings: true }), path).toBe(bookingsEnabled ? article : undefined);
      expect(helpFor(path, { bookings: false }), path).toBeUndefined();
    }
    for (const path of ["/app/bookings/nowhere", "/app/bookingsx"]) expect(routeInfo(path, true), path).toEqual(routeInfo("/app"));
    // ADR 0110 §1's word for the place, the same in the bar and in the tab title.
    expect([de.app.nav.bookings, en.app.nav.bookings, ar.app.nav.bookings]).toEqual(["Buchungen", "Bookings", "الحجوزات"]);
    for (const locale of [de, en, ar]) expect(locale.app.meta.bookings).toBe(locale.app.nav.bookings);
    expect([de.app.bookings.panes, en.app.bookings.panes, ar.app.bookings.panes].map(({ overview, services, hours, options }) => [overview, services, hours, options].join(" · "))).toEqual([
      "Übersicht · Leistungen · Zeiten · Optionen",
      "Overview · Services · Hours · Options",
      "نظرة عامة · الخدمات · الأوقات · الخيارات",
    ]);
  });

  it("counts every Settings path, known or not, as the settings section", () => {
    for (const path of ["/app/settings", "/app/settings/", "/app/settings/account", "/app/settings/address", "/app/settings/legal", "/app/settings/unknown"]) {
      expect(isSettingsPath(path.replace(/\/$/, ""))).toBe(true);
      expect(routeInfo(path).section).toBe("settings");
      expect(routeInfo(path).tab).toBeNull();
    }
    expect(routeInfo("/app/settings/unknown")).toEqual({ title: "nav.settings", tab: null, parent: SETTINGS_HREF, section: "settings" });
  });

  it("treats an unknown path as Home", () => {
    expect(routeInfo("/app/nowhere")).toEqual({ title: "nav.home", tab: "home", parent: null, section: "home" });
    expect(routeInfo("/app/")).toEqual(routeInfo("/app"));
  });

  it("links every section to its place", () => {
    expect(SECTION_HREF).toEqual({ ...TAB_HREF, bookings: "/app/bookings", mediaKit: "/app/media-kit", invite: "/app/invite", settings: "/app/settings" });
    for (const tab of TABS) {
      expect(routeInfo(SECTION_HREF[tab])).toMatchObject({ tab, section: tab, parent: null });
    }
    expect(routeInfo(SECTION_HREF.bookings, true).section).toBe("bookings");
    expect(routeInfo(SECTION_HREF.mediaKit).section).toBe("mediaKit");
    expect(routeInfo(SECTION_HREF.invite).section).toBe("invite");
    expect(routeInfo(SECTION_HREF.settings).section).toBe("settings");
  });

  it("still lets Fertig return to Invite but never to the own page", () => {
    expect(isReturnPath("/app/invite")).toBe(true);
    expect(isReturnPath("/app/preview")).toBe(false);
  });
});

describe("the tab bar's marked tab", () => {
  it("marks the screen's own tab", () => {
    for (const tab of TABS) expect(markedTab(TAB_HREF[tab])).toBe(tab);
    expect(markedTab("/app/")).toBe("home");
  });

  it("marks no tab on a pushed screen, wherever it was opened from", () => {
    for (const path of [SETTINGS_HREF, "/app/settings/account", "/app/settings/address", "/app/settings/legal", "/app/settings/unknown", INVITE_HREF, MEDIA_KIT_HREF]) {
      expect(markedTab(path)).toBeNull();
      expect(markedTab(`${path}/`)).toBeNull();
    }
  });

  it("marks a tab just tapped at once, before its screen has loaded", () => {
    expect(markedTab(SETTINGS_HREF, "analytics")).toBe("analytics");
    expect(markedTab("/app", "page")).toBe("page");
    expect(markedTab(INVITE_HREF, null)).toBeNull();
  });
});

describe("the section panel", () => {
  it("lists parts only for places with four or more of them, or with panes", () => {
    for (const counted of [true, false]) {
      expect(hasSectionPanel("home", counted)).toBe(false);
      expect(hasSectionPanel("page", counted)).toBe(false);
      expect(hasSectionPanel("design", counted)).toBe(false);
      expect(hasSectionPanel("invite", counted)).toBe(true);
      // Buchungen's panel lists its four panes.
      expect(hasSectionPanel("bookings", counted)).toBe(true);
      // The media kit's editor has more parts than any other place (status, reach, contact and P7's groups).
      expect(hasSectionPanel("mediaKit", counted)).toBe(true);
      expect(hasSectionPanel("settings", counted)).toBe(true);
    }
    // Stats has five parts with numbers; real accounts see one empty state (nothing to point at).
    expect(hasSectionPanel("analytics", true)).toBe(true);
    expect(hasSectionPanel("analytics", false)).toBe(false);
  });

  it("follows the route: Arbeiten and every Settings pane belong to their place", () => {
    expect(hasSectionPanel(routeInfo(WORK_HREF).section, true)).toBe(false);
    expect(hasSectionPanel(routeInfo("/app/settings/legal").section, false)).toBe(true);
  });
});

describe("design tabs in the URL", () => {
  it("reads ?tab= and falls back to Color", () => {
    expect(DESIGN_TABS).toEqual(["color", "fonts", "buttons"]);
    for (const tab of DESIGN_TABS) expect(designTabFrom(tab)).toBe(tab);
    expect(designTabFrom(null)).toBe("color");
    expect(designTabFrom("")).toBe("color");
    expect(designTabFrom("junk")).toBe("color");
    expect(designTabFrom("FONTS")).toBe("color");
  });
});

describe("panel anchors", () => {
  it("are unique, valid ids", () => {
    const ids = Object.values(NAV_ANCHORS);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z-]*[a-z]$/);
  });

  it("name the media kit editor's parts with `kit-*`, never the kit renderer's `mk-*` / `mkp-*` ids", () => {
    const kit = [NAV_ANCHORS.kitStatus, NAV_ANCHORS.kitIntro, NAV_ANCHORS.kitReach, NAV_ANCHORS.kitAudience, NAV_ANCHORS.kitCollabs, NAV_ANCHORS.kitWork, NAV_ANCHORS.kitOffer, NAV_ANCHORS.kitContact];
    expect(kit).toEqual(["kit-status", "kit-intro", "kit-reach", "kit-audience", "kit-collabs", "kit-work", "kit-offer", "kit-contact"]);
    for (const id of Object.values(NAV_ANCHORS)) expect(id, id).not.toMatch(/^mkp?-/);
  });

  it("include the four Invite sections", () => {
    expect([NAV_ANCHORS.inviteLink, NAV_ANCHORS.inviteRewards, NAV_ANCHORS.invitePeople, NAV_ANCHORS.inviteRules]).toEqual([
      "invite-link",
      "invite-rewards",
      "invite-people",
      "invite-rules",
    ]);
  });
});

describe("help for a screen (W-04)", () => {
  it("names the article of the screens that have one", () => {
    expect(helpFor("/app/analytics")).toBe("statistik");
    expect(helpFor("/app/settings/address")).toBe("seitenadresse");
    expect(helpFor("/app/settings/legal")).toBe("impressum");
    expect(helpFor("/app/settings/account")).toBe("konto-loeschen");
    expect(helpFor("/app")).toBe("teilen");
    expect(helpFor("/app/analytics/")).toBe("statistik");
    // No article of its own: the help page's start.
    for (const path of ["/app/settings", "/app/settings/plan", "/app/settings/visibility", "/app/invite", "/app/media-kit", "/app/nowhere"]) expect(helpFor(path), path).toBeUndefined();
    // The switch's own article, only in a build with the switch (ADR 0098).
    expect(helpFor("/app/settings/publishing", { publishing: true })).toBe("veroeffentlichen");
    expect(helpFor("/app/settings/publishing", { publishing: false })).toBeUndefined();
    expect(helpFor("/app/settings/publishing", {})).toBeUndefined();
    for (const path of ["/app", "/app/editor", "/app/work", "/app/design", "/app/analytics", "/app/settings/address", "/app/settings/legal", "/app/settings/account"]) {
      const slug = helpFor(path);
      expect(slug && isHelpSlug(slug), path).toBe(true);
    }
  });

  it("links an article that follows a switch only while the browser knows that switch is on (PLAN I-19)", () => {
    // Build flags only: the counting switch is a server variable the dashboard cannot read.
    expect(HELP_SWITCHES).not.toHaveProperty("statistics");
    // Articles without a switch are linked whatever the switches say.
    for (const path of ["/app", "/app/editor", "/app/analytics", "/app/settings/account"]) expect(helpFor(path, {}), path).toBe(helpFor(path));
  });

  it("knows of each linked article the switch the article itself follows (HELP_REQUIRES is a copy)", () => {
    const linked = HELP_ARTICLES.filter((article) => Object.hasOwn(HELP_REQUIRES, article.slug));
    expect(linked.map((article) => article.slug).sort()).toEqual(Object.keys(HELP_REQUIRES).sort());
    for (const article of linked) expect(HELP_REQUIRES[article.slug], article.slug).toBe("requires" in article ? article.requires : undefined);
    // Every article a screen links to either follows no switch or is in the copy.
    for (const path of ["/app", "/app/editor", "/app/work", "/app/design", "/app/analytics", "/app/settings/address", "/app/settings/legal", "/app/settings/account", "/app/settings/publishing", ...BOOKINGS_PANES.map(bookingsPaneHref)]) {
      const article = HELP_ARTICLES.find((entry) => entry.slug === helpFor(path, { publishing: true, bookings: true }));
      if (article !== undefined && "requires" in article) expect(HELP_REQUIRES[article.slug], path).toBe(article.requires);
    }
    expect(HELP_SWITCHES.bookings).toBe(supabaseEnabled && bookingsEnabled);
  });

  it("links the manual publishing article only in a build with manual publishing (ADR 0098)", () => {
    // A build flag (NEXT_PUBLIC_MANUAL_PUBLISHING with real accounts, always in the demo): the browser reads it.
    expect(HELP_SWITCHES.publishing).toBe(manualPublishingEnabled);
    const article = HELP_ARTICLES.find((entry) => entry.slug === "veroeffentlichen");
    if (!article) throw new Error("no veroeffentlichen article");
    expect(articleListed(article, HELP_SWITCHES)).toBe(manualPublishingEnabled);
    expect(articleListed(article, { ...HELP_SWITCHES, publishing: true })).toBe(true);
    expect(articleListed(article, { ...HELP_SWITCHES, publishing: false })).toBe(false);
  });

  it("links to the help page in the same language, with the article as its anchor", () => {
    expect(helpLink("de", "statistik")).toBe("/hilfe#statistik");
    expect(helpLink("ar")).toBe("/help");
    for (const locale of ["de", "en", "ar"]) expect(`/${locale}${helpLink(locale, "impressum")}`).toBe(helpHref(locale, "impressum"));
  });
});
