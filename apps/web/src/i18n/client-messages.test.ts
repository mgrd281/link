import { gzipSync } from "node:zlib";

import type { AbstractIntlMessages } from "next-intl";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { TRY_AI_ANY } from "@/features/marketing/try-ai";
import { bookingsEnabled } from "@/lib/flags";

import { CLIENT_NAMESPACES, clientMessages, pickMessages } from "./client-messages";

type Messages = Record<string, unknown>;
const CATALOGUES = { de, en, ar } as unknown as Record<"de" | "en" | "ar", AbstractIntlMessages>;
const DE = CATALOGUES.de;

const has = (messages: Messages, path: string): boolean => {
  let node: unknown = messages;
  for (const key of path.split(".")) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) return false;
    node = (node as Messages)[key];
  }
  return true;
};

describe("client messages per route group (E-03)", () => {
  const all = { a: { x: "1", y: { z: "2" } }, b: { w: "3" }, c: "4" };

  it("picks namespaces and paths, all with `*`, and leaves out `!` paths in order", () => {
    expect(pickMessages(all, ["a.y", "c"])).toEqual({ a: { y: { z: "2" } }, c: "4" });
    expect(pickMessages(all, ["*", "!a.y", "!b"])).toEqual({ a: { x: "1" }, c: "4" });
    expect(pickMessages(all, ["!a", "a.x"])).toEqual({ a: { x: "1" } });
    expect(pickMessages(all, ["missing", "a.missing"])).toEqual({});
  });

  it("copies what it picks, so a group never shares objects with the catalogue", () => {
    const picked = pickMessages(all, ["a"]) as { a: { y: { z: string } } };
    picked.a.y.z = "changed";
    expect(all.a.y.z).toBe("2");
  });

  it("names only messages that exist, in all three languages", () => {
    for (const [group, entries] of Object.entries(CLIENT_NAMESPACES)) {
      for (const entry of entries) {
        if (entry === "*") continue;
        const path = entry.replace(/^!/, "");
        for (const [locale, messages] of Object.entries(CATALOGUES)) expect(has(messages, path), `${group}: ${entry} in ${locale}`).toBe(true);
      }
    }
  });

  it("gives the sign-up, legal and checkout pages the site's words and their own", () => {
    for (const group of ["auth", "legal", "checkout"] as const) {
      expect(CLIENT_NAMESPACES[group].slice(0, CLIENT_NAMESPACES.site.length)).toEqual([...CLIENT_NAMESPACES.site]);
    }
    expect(has(clientMessages(DE, "auth"), "auth.errors")).toBe(true);
    expect(has(clientMessages(DE, "legal"), "legal.cancel")).toBe(true);
    expect(has(clientMessages(DE, "checkout"), "checkout.done")).toBe(true);
  });

  it("keeps the website's words small: they travel inside every page's HTML (ADR 0008)", () => {
    const site = clientMessages(DE, "site");
    // What only other areas read stays out: sign-up, legal texts, checkout, the team console, e-mails.
    for (const namespace of ["auth", "legal", "checkout", "service", "admin", "email", "ui", "design"]) expect(has(site, namespace), namespace).toBe(false);
    // 9 KB: the home page's whole HTML is budgeted at 60 KB (WP4.3b: 7.4 KB in German, 8.4 KB in Arabic).
    for (const locale of ["de", "en", "ar"] as const) {
      const size = gzipSync(JSON.stringify(clientMessages(CATALOGUES[locale], "site"))).length;
      expect(size, `site words in ${locale}: ${String(size)} bytes gzip`).toBeLessThan(9_000);
    }
  });

  it("gives every page the not-found sentence the iPhone app shows, and only that of the app's words", () => {
    for (const group of ["site", "help", "auth", "legal", "checkout"] as const) {
      const messages = clientMessages(DE, group);
      expect(has(messages, "appMode.errors.notFoundBody"), group).toBe(true);
      expect(has(messages, "appMode.ai"), group).toBe(false);
    }
  });

  it("keeps the installed app's server-only words (manifest, offline page) out of every page", () => {
    for (const group of Object.keys(CLIENT_NAMESPACES) as (keyof typeof CLIENT_NAMESPACES)[]) expect(has(clientMessages(DE, group), "pwa"), group).toBe(false);
    // The dashboard's install sheet reads its own words in the browser.
    expect(has(clientMessages(DE, "app"), "app.install.prompt.button")).toBe(true);
  });

  it("gives the dashboard Buchungen's words only with bookings on, and no other area ever (ADR 0110 §16)", () => {
    for (const [locale, catalogue] of Object.entries(CATALOGUES)) {
      expect(has(clientMessages(catalogue, "app"), "app.bookings.panes.overview"), locale).toBe(bookingsEnabled);
      expect(has(clientMessages(catalogue, "app"), "app.palette.words.bookings"), locale).toBe(bookingsEnabled);
      for (const group of ["site", "admin", "design", "directions", "creator"] as const) expect(has(clientMessages(catalogue, group), "app.bookings"), `${group} in ${locale}`).toBe(false);
      // The menu's place and the page's title are a word each, read only where the flag puts the place.
      expect(has(clientMessages(catalogue, "app"), "app.nav.bookings"), locale).toBe(true);
    }
  });

  it("gives the team console its booking words only with bookings on, and no other area ever (plan B8)", () => {
    for (const [locale, catalogue] of Object.entries(CATALOGUES)) {
      expect(has(catalogue, "admin.bookings.title"), locale).toBe(true);
      expect(has(clientMessages(catalogue, "admin"), "admin.bookings"), locale).toBe(bookingsEnabled);
      // The handful outside `admin.bookings` stays in the signed-in console, like `admin.nav.orders` without payments.
      expect(has(clientMessages(catalogue, "admin"), "admin.nav.bookings"), locale).toBe(true);
      for (const group of Object.keys(CLIENT_NAMESPACES).filter((name) => name !== "admin") as (keyof typeof CLIENT_NAMESPACES)[]) expect(has(clientMessages(catalogue, group), "admin"), `${group} in ${locale}`).toBe(false);
    }
  });

  it("keeps the information pages' words and the help articles on the server: no page of any group carries them", () => {
    for (const [locale, catalogue] of Object.entries(CATALOGUES)) {
      for (const group of Object.keys(CLIENT_NAMESPACES) as (keyof typeof CLIENT_NAMESPACES)[]) {
        const messages = clientMessages(catalogue, group);
        expect(has(messages, "sitePages"), `${group} in ${locale}`).toBe(false);
        expect(has(messages, "help.articles"), `${group} in ${locale}`).toBe(false);
      }
      // The help page's search still gets its own words.
      expect(has(clientMessages(catalogue, "help"), "help.search"), locale).toBe(true);
    }
  });

  it("leaves the AI run's words out of the website while no AI tab can show (phase 1: no real recording)", () => {
    const site = clientMessages(DE, "site");
    for (const path of ["ai.run", "app.ai.platform", "app.ai.review.topics", "marketing.try.ai"]) expect(has(site, path), path).toBe(TRY_AI_ANY);
    // The playground's own words stay.
    expect(has(site, "marketing.try.tabs")).toBe(true);
  });

  it("gives the example pages and the playground's phone a creator page's island words, not a portfolio's server-rendered ones", () => {
    const site = clientMessages(DE, "site");
    expect(has(site, "creator.portfolio.viewer")).toBe(true);
    expect(has(site, "creator.privacyAllow")).toBe(true);
    expect(has(site, "creator.portfolio.work")).toBe(false);
    expect((clientMessages(DE, "site") as { creator: unknown }).creator).toEqual((clientMessages(DE, "creator") as { creator: unknown }).creator);
  });

  it("keeps the media kit's words out of creator pages and the website: the kit is rendered on the server (ADR 0095)", () => {
    for (const group of ["creator", "site"] as const) {
      const messages = clientMessages(DE, group);
      expect(has(messages, "mediaKit"), group).toBe(false);
      // Not under another namespace either: no key of any depth is called mediaKit.
      expect(JSON.stringify(messages), group).not.toContain('"mediaKit"');
    }
    // The dashboard's aside draws the kit in the browser, so its group carries them.
    expect(has(clientMessages(DE, "app"), "mediaKit.sections.reach")).toBe(true);
  });

  it("keeps a long date list's fold words on the server: the summary is drawn there, in both paths (ADR 0096)", () => {
    for (const group of ["creator", "site"] as const) {
      const messages = clientMessages(DE, group);
      expect(has(messages, "creator.events"), group).toBe(false);
      // The month tabs' island still gets its own two words.
      for (const path of ["creator.allDates", "creator.filterMonths"]) expect(has(messages, path), `${group}: ${path}`).toBe(true);
    }
    expect(has(DE, "creator.events.showAll")).toBe(true);
    // Leaving them out costs the website's Arabic words nothing: still under the 9,000 B budget.
    expect(gzipSync(JSON.stringify(clientMessages(CATALOGUES.ar, "site"))).length).toBeLessThan(9_000);
  });

  it("keeps the tour dates' attribution line on the server: creator pages and the website carry no byte of it (ADR 0104)", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const catalogue = CATALOGUES[locale];
      const events = (catalogue as { creator: { events: Messages } }).creator.events;
      expect(events.feedSource, locale).toContain("<bdi>{name}</bdi>");
      // The same words as a catalogue without the key: the line is drawn in server HTML only.
      const { feedSource: _line, ...rest } = events;
      const without = { ...catalogue, creator: { ...(catalogue as { creator: Messages }).creator, events: rest } } as AbstractIntlMessages;
      for (const group of ["creator", "site"] as const) {
        expect(has(clientMessages(catalogue, group), "creator.events.feedSource"), `${group} in ${locale}`).toBe(false);
        expect(JSON.stringify(clientMessages(catalogue, group)), `${group} in ${locale}`).toBe(JSON.stringify(clientMessages(without, group)));
      }
      // The dashboard's preview draws the Poster in the browser, merged feeds included.
      expect(has(clientMessages(catalogue, "app"), "creator.events.feedSource"), locale).toBe(true);
    }
  });

  it("gives the offsale row's arrow its name wherever the browser draws a merged Poster (ADR 0104, follow-up \"An offsale state\")", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const catalogue = CATALOGUES[locale];
      // The dashboard's preview and Home (/app/preview, the editor), the team area's screens and the design playground draw it in the browser.
      for (const group of ["app", "admin", "design", "directions"] as const) expect(has(clientMessages(catalogue, group), "creator.events.details"), `${group} in ${locale}`).toBe(true);
      // Creator pages draw rows on the server; the sign-up draft and the website's phones never carry a synced show.
      for (const group of ["creator", "site", "auth"] as const) expect(has(clientMessages(catalogue, group), "creator.events.details"), `${group} in ${locale}`).toBe(false);
    }
    expect([de.creator.events.details, en.creator.events.details, ar.creator.events.details]).toEqual(["Mehr Infos", "Details", "التفاصيل"]);
  });

  it("keeps the release words server-only on creator pages and the website (ADR 0099)", () => {
    // cards.tsx draws a release's countdown on the server; the site's client renderers (the playground's phone, the
    // sign-up draft) build blocks from pasted links, which never carry a date.
    for (const locale of ["de", "en", "ar"] as const) {
      expect(has(CATALOGUES[locale], "creator.release.soon"), locale).toBe(true);
      for (const group of ["site", "creator"] as const) expect(has(clientMessages(CATALOGUES[locale], group), "creator.release"), `${group} in ${locale}`).toBe(false);
    }
    // The other creator words still travel; the release's neighbours are untouched.
    for (const group of ["site", "creator"] as const) {
      const messages = clientMessages(DE, group);
      for (const path of ["creator.outNow", "creator.listenOn", "creator.chooseService"]) expect(has(messages, path), `${group}: ${path}`).toBe(true);
    }
    // Areas that draw the renderer in the browser (the dashboard's preview, the team console, the prototypes) carry them.
    for (const group of ["app", "admin", "directions"] as const) expect(has(clientMessages(DE, group), "creator.release.presaveOn"), group).toBe(true);
    // The dashboard's row badge words live in their own namespace, which the website never ships; the dashboard and
    // the team console (which draws the same Page list) do, as they do the music sheet's hint and pre-save switch.
    for (const locale of ["de", "en", "ar"] as const) {
      expect(has(CATALOGUES[locale], "app.release.badgeShort"), locale).toBe(true);
      expect(has(clientMessages(CATALOGUES[locale], "site"), "app.release"), `site in ${locale}`).toBe(false);
      expect(has(clientMessages(CATALOGUES[locale], "site"), "app.fields"), `site in ${locale}`).toBe(false);
      for (const group of ["app", "admin"] as const) {
        for (const path of ["app.release.badgeShort", "app.release.badge", "app.release.badgeLater", "app.fields.presave", "app.fields.releaseDateUpcomingHint"]) {
          expect(has(clientMessages(CATALOGUES[locale], group), path), `${group} in ${locale}: ${path}`).toBe(true);
        }
      }
    }
    // Excluded, they cost the website's words nothing: in every language the site ships exactly what it would without them.
    for (const locale of ["de", "en", "ar"] as const) {
      const catalogue = CATALOGUES[locale] as unknown as { creator: Messages };
      const creator = Object.fromEntries(Object.entries(catalogue.creator).filter(([key]) => key !== "release"));
      const without = { ...catalogue, creator } as unknown as AbstractIntlMessages;
      for (const group of ["site", "creator"] as const) {
        expect(JSON.stringify(clientMessages(CATALOGUES[locale], group)), `${group} in ${locale}`).toBe(JSON.stringify(clientMessages(without, group)));
      }
    }
  });

  it("keeps the desktop QR code's words on the server: creator pages and the website ship none of them (ADR 0101)", () => {
    for (const group of ["creator", "site"] as const) {
      const messages = clientMessages(DE, group);
      expect(has(messages, "creator.desktopQr"), group).toBe(false);
      // Not under another namespace either: no key of any depth is called desktopQr.
      expect(JSON.stringify(messages), group).not.toContain('"desktopQr"');
      // The rest of the creator words still travel.
      expect(has(messages, "creator.privacyAllow"), group).toBe(true);
    }
    // The catalogue holds them in all three languages, and the dashboard's previews (the app group) read them.
    for (const locale of ["de", "en", "ar"] as const) {
      for (const key of ["title", "hint", "label"]) expect(has(CATALOGUES[locale], `creator.desktopQr.${key}`), `${locale}: ${key}`).toBe(true);
    }
    for (const key of ["title", "hint", "label"]) expect(has(clientMessages(DE, "app"), `creator.desktopQr.${key}`), key).toBe(true);
    // The creator words that travel are the same with or without them in the catalogue: 0 B more per creator page.
    const without = structuredClone(DE) as { creator: Record<string, unknown> };
    Reflect.deleteProperty(without.creator, "desktopQr");
    for (const group of ["creator", "site"] as const) expect(clientMessages(without as AbstractIntlMessages, group), group).toEqual(clientMessages(DE, group));
  });

  it("keeps the moving pictures' button words on the server: the island takes them as props (ADR 0024, ADR 0094)", () => {
    // motion.tsx and cards.tsx name the play/pause buttons (a hero's or an image block's moving picture, a clip by its
    // place in a row) and hand the names to HeroMotionIsland, which reads no translations: on creator pages and on the
    // website they are drawn on the server, so no page ships them in its words (they travel once, as the island's props).
    const KEYS = ["motionPlay", "motionPause", "clipPlay", "clipPause"];
    for (const locale of ["de", "en", "ar"] as const) {
      for (const key of KEYS) expect(has(CATALOGUES[locale], `creator.${key}`), `${locale}: ${key}`).toBe(true);
      for (const group of ["creator", "site"] as const) {
        const messages = clientMessages(CATALOGUES[locale], group);
        for (const key of KEYS) expect(has(messages, `creator.${key}`), `${group} in ${locale}: ${key}`).toBe(false);
        // The rest of the creator words still travel.
        expect(has(messages, "creator.privacyAllow"), `${group} in ${locale}`).toBe(true);
      }
    }
    // Areas that draw the renderer in the browser (the dashboard's preview, the team console, the design system and the
    // prototypes) keep them.
    for (const group of ["app", "admin", "design", "directions"] as const) for (const key of KEYS) expect(has(clientMessages(DE, group), `creator.${key}`), `${group}: ${key}`).toBe(true);
  });

  it("gives creator pages their islands' words and not the portfolio's server-rendered ones", () => {
    const creator = clientMessages(DE, "creator");
    expect(has(creator, "creator.portfolio.viewer")).toBe(true);
    expect(has(creator, "creator.privacyAllow")).toBe(true);
    expect(has(creator, "marketing")).toBe(false);
    expect(Object.keys((creator as { creator: { portfolio: Messages } }).creator.portfolio).length).toBeLessThan(
      Object.keys((DE as { creator: { portfolio: Messages } }).creator.portfolio).length,
    );
  });
});
