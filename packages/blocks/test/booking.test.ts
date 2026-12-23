import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BOOKING_ACTION_ID, bookingBarLink, bookingView, readBookingHours, readBookingOffer, type BookingContext } from "../src/booking";
import { hoursGroups, isBookingAddress, withBookingOffer } from "../src/booking-merge";
import { blocksShownNow } from "../src/events";
import { selfTitle } from "../src/project";
import { BOOKING_SERVICES_MAX, BOOKING_TITLE_MAX, HERO_LINKS } from "../src/rules";
import { blockSchema, pageSchema, type Block, type BlockOf, type Page } from "../src/schema";

/**
 * The booking block and the derived action (ADR 0110 §7): `withBookingOffer` is pure and leaves a page without any
 * booking part byte-equal; with no offer it takes every way into the flow off the page; with one it draws the block's
 * rows and puts one "Termin buchen" first among the opening links (or only in the bar), never two entries of a kind.
 */

const NOW = new Date("2026-12-21T12:00:00Z");
const base = { visible: true, highlight: false } as const;
const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "mila", displayName: "Mila Sommer", bio: "", avatar, locale: "de" as const, verified: false };

const link = (id: string, url = `https://example.com/${id}`, extra: Partial<BlockOf<"link">> = {}): BlockOf<"link"> => ({ ...base, id, type: "link", title: `Link ${id}`, url, ...extra });
const header = (id: string, title = `Section ${id}`): BlockOf<"header"> => ({ ...base, id, type: "header", title });
const text = (id: string): BlockOf<"text"> => ({ ...base, id, type: "text", text: `Text ${id}` });
const booking = (id = "book", extra: Partial<BlockOf<"booking">> = {}): BlockOf<"booking"> => ({ ...base, id, type: "booking", ...extra });
const contact = (extra: Partial<BlockOf<"contact">> = {}): BlockOf<"contact"> => ({
  ...base,
  id: "contact",
  type: "contact",
  title: "Schreib mir",
  primary: { label: "Termin", url: "/mila/termin", icon: "calendar" },
  links: [
    { kind: "calendar", url: "https://link-web-one.vercel.app/mila/termin?service=1" },
    { kind: "email", url: "mailto:mila@example.com" },
    { kind: "phone", label: "Anrufen", url: "tel:+4930123" },
  ],
  ...extra,
});
const page = (blocks: Block[], extra: Partial<Page["profile"]> = {}): Page => ({ profile: { ...profile, ...extra }, blocks });

const SERVICE_A = "11111111-1111-4111-8111-111111111111";
const SERVICE_B = "22222222-2222-4222-8222-222222222222";
const SERVICE_C = "33333333-3333-4333-8333-333333333333";
const STUDIO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VISIT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VIDEO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

/** An offer as `booking_offer_for()` builds it (supabase/migrations/20261220100000_bookings.sql). */
const offer = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  displayName: "Mila Sommer",
  avatar,
  timeZone: "Europe/Berlin",
  rules: { minNoticeMinutes: 120, maxDaysAhead: 60 },
  fields: { phone: "optional", note: "optional" },
  pageAction: true,
  hoursAreOpening: false,
  services: [
    {
      id: SERVICE_A,
      title: "Massage",
      description: null,
      currency: "EUR",
      options: [
        { id: "o1", minutes: 60, placeId: STUDIO, priceMode: "fixed", priceCents: 6900, approval: "auto" },
        { id: "o2", minutes: 90, placeId: VISIT, priceMode: "fixed", priceCents: 9900, approval: "auto" },
      ],
    },
    { id: SERVICE_B, title: "Erstgespräch", description: "Kurz kennenlernen", currency: "EUR", options: [{ id: "o3", minutes: 30, placeId: VIDEO, priceMode: "free", priceCents: null, approval: "auto" }] },
    { id: SERVICE_C, title: "Paket", description: null, currency: "EUR", options: [{ id: "o4", minutes: 120, placeId: STUDIO, priceMode: "on_request", priceCents: null, approval: "manual" }] },
  ],
  places: [
    { id: STUDIO, kind: "studio", label: "Studio Kreuzberg", detail: "Oranienstr. 1", sendsLinkSelf: null, travel: false },
    { id: VISIT, kind: "visit", label: "Hausbesuch", detail: "Berlin", sendsLinkSelf: null, travel: true },
    { id: VIDEO, kind: "video", label: "Video", detail: null, sendsLinkSelf: true, travel: false },
  ],
  legal: { name: "Mila Sommer", address: "Berlin", email: "mila@example.com" },
  ...extra,
});
const hours = { timeZone: "Europe/Berlin", days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, ranges: [[540, 780], [840, 1200]] })).concat([{ weekday: 6, ranges: [[600, 840]] }]) };

const ctx: BookingContext = {
  username: "mila",
  hosts: ["link-web-one.vercel.app"],
  hours: null,
  now: NOW,
  words: { action: "Termin buchen", bar: "Buchen", subtitle: "Freie Zeiten ansehen", kinds: { email: "E-Mail", phone: "Telefon", whatsapp: "WhatsApp", calendar: "Termin", cv: "Lebenslauf", link: "Website" } },
};

const ids = (value: Page): string[] => value.blocks.map((block) => block.id);
const shown = (value: Page): Block[] => blocksShownNow(value.blocks, NOW);

describe("the booking block in the schema", () => {
  it("is { type: booking, title? ≤ 80, services? uuid[] ≤ 12, hours? }", () => {
    expect(BOOKING_TITLE_MAX).toBe(80);
    expect(BOOKING_SERVICES_MAX).toBe(12);
    expect(blockSchema.parse({ id: "b", type: "booking" })).toEqual({ id: "b", type: "booking", visible: true, highlight: false });
    expect(blockSchema.safeParse({ id: "b", type: "booking", title: "Termine", services: [SERVICE_A], hours: true }).success).toBe(true);
    expect(blockSchema.safeParse({ id: "b", type: "booking", title: "x".repeat(81) }).success).toBe(false);
    expect(blockSchema.safeParse({ id: "b", type: "booking", services: ["not-a-uuid"] }).success).toBe(false);
    expect(blockSchema.safeParse({ id: "b", type: "booking", services: Array.from({ length: 13 }, () => SERVICE_A) }).success).toBe(false);
  });

  it("never stores what the page draws from the live offer (`live` is dropped on parse)", () => {
    const parsed = blockSchema.parse({ id: "b", type: "booking", live: { rows: [{ title: "fake" }] } });
    expect("live" in parsed).toBe(false);
  });

  it("is one per page", () => {
    expect(pageSchema.safeParse({ profile, blocks: [booking("a")] }).success).toBe(true);
    expect(pageSchema.safeParse({ profile, blocks: [booking("a"), booking("b")] }).success).toBe(false);
  });

  it("opens a section of its own with a title, and sits in the current one without", () => {
    expect(selfTitle(booking("b", { title: "Termine" }))).toBe("Termine");
    expect(selfTitle(booking("b"))).toBeNull();
  });
});

describe("reading the offer and the hours", () => {
  it("takes what SQL builds and refuses anything else", () => {
    expect(readBookingOffer(null)).toBeNull();
    expect(readBookingOffer({})).toBeNull();
    expect(readBookingOffer(offer({ services: [] }))).toBeNull();
    const read = readBookingOffer(offer());
    expect(read?.services.map((service) => service.id)).toEqual([SERVICE_A, SERVICE_B, SERVICE_C]);
    expect(read?.pageAction).toBe(true);
    // A service whose options name no known place, or an option without minutes, is left out.
    const broken = readBookingOffer(offer({ services: [{ id: SERVICE_A, title: "X", currency: "EUR", options: [{ id: "o", minutes: 0, placeId: STUDIO, priceMode: "fixed", priceCents: 1 }] }] }));
    expect(broken).toBeNull();
    expect(readBookingHours(hours)?.days).toHaveLength(6);
    expect(readBookingHours({ timeZone: "Europe/Berlin", days: [{ weekday: 9, ranges: [[0, 60]] }] })).toBeNull();
  });

  it("merges the week into runs of days with the same ranges", () => {
    const read = readBookingHours(hours);
    expect(read && hoursGroups(read)).toEqual([
      { from: 1, to: 5, ranges: [[540, 780], [840, 1200]] },
      { from: 6, to: 6, ranges: [[600, 840]] },
    ]);
    // Ranges that touch become one; days that differ stay apart.
    const touching = readBookingHours({ timeZone: "UTC", days: [{ weekday: 1, ranges: [[540, 600], [600, 720]] }, { weekday: 3, ranges: [[540, 720]] }] });
    expect(touching && hoursGroups(touching)).toEqual([
      { from: 1, to: 1, ranges: [[540, 720]] },
      { from: 3, to: 3, ranges: [[540, 720]] },
    ]);
  });
});

describe("the account's own booking address", () => {
  const address = (url: string) => isBookingAddress(url, ctx);
  it("is /<username>/termin, relative or on Linkyo's hosts, with any query", () => {
    for (const url of ["/mila/termin", "/mila/termin/", "/Mila/termin?service=1", "https://link-web-one.vercel.app/mila/termin", "https://www.link-web-one.vercel.app/mila/termin#x"]) {
      expect(address(url), url).toBe(true);
    }
  });
  it("is nothing else", () => {
    for (const url of ["/mila/termine", "/mila/terminal", "/other/termin", "https://example.com/mila/termin", "/termin", "mailto:mila@example.com", "javascript:/mila/termin", "not a url"]) {
      expect(address(url), url).toBe(false);
    }
  });
  it("is /termin alone only on the account's own domains", () => {
    expect(isBookingAddress("https://mila-sommer.de/termin", { ...ctx, domains: ["mila-sommer.de"] })).toBe(true);
    expect(isBookingAddress("https://mila-sommer.de/termin", ctx)).toBe(false);
  });
});

describe("withBookingOffer without an offer", () => {
  it("leaves a page without any booking part byte-equal (the same object)", () => {
    const plain = page([link("a"), header("h"), text("t"), contact({ primary: { label: "Mail", url: "mailto:mila@example.com" }, links: [] })], { barAction: "a" });
    const before = JSON.stringify(plain);
    expect(withBookingOffer(plain, null, ctx)).toBe(plain);
    expect(withBookingOffer(plain, null, { ...ctx, hours: readBookingHours(hours) })).toBe(plain);
    expect(JSON.stringify(plain)).toBe(before);
  });

  it("drops links to the booking route, the bar action that named one, and contact ways there", () => {
    const shownPage = withBookingOffer(page([link("own", "/mila/termin"), link("a"), contact()], { barAction: "own" }), null, ctx);
    expect(ids(shownPage)).toEqual(["a", "contact"]);
    expect(shownPage.profile.barAction).toBeUndefined();
    const band = shownPage.blocks.find((block): block is BlockOf<"contact"> => block.type === "contact");
    // The primary pointed there: the next way that is not the route takes its place, with its kind's words.
    expect(band?.primary).toEqual({ label: "E-Mail", url: "mailto:mila@example.com", icon: "mail" });
    expect(band?.links).toEqual([{ kind: "phone", label: "Anrufen", url: "tel:+4930123" }]);
  });

  it("drops a contact band whose only way was the route (no dead button)", () => {
    const shownPage = withBookingOffer(page([link("a"), contact({ links: [] })]), null, ctx);
    expect(ids(shownPage)).toEqual(["a"]);
  });

  it("keeps another bar action and unrelated links as they are", () => {
    const own = link("a");
    const shownPage = withBookingOffer(page([link("own", "/mila/termin"), own], { barAction: "a" }), null, ctx);
    expect(shownPage.profile.barAction).toBe("a");
    expect(shownPage.blocks[0]).toBe(own);
  });

  it("drops a header's section action that leads there", () => {
    const shownPage = withBookingOffer(page([{ ...header("h"), action: { label: "Alle Termine", url: "/mila/termin" } }, text("t")]), null, ctx);
    expect(shownPage.blocks[0]).toEqual(header("h"));
  });

  it("draws no booking block, and leaves no orphan section title", () => {
    const shownPage = withBookingOffer(page([link("a"), header("h"), booking("b"), header("h2"), text("t")]), null, ctx);
    expect(shown(shownPage).map((block) => block.id)).toEqual(["a", "h2", "t"]);
  });

  it("keeps a block with hours: true as a plain hours list while the hours are there", () => {
    const withHours = { ...ctx, hours: readBookingHours(hours) };
    const shownPage = withBookingOffer(page([booking("b", { hours: true, title: "Öffnungszeiten" })]), null, withHours);
    const view = bookingView(shownPage.blocks[0]!);
    expect(view?.rows).toEqual([]);
    expect(view?.hours?.groups).toHaveLength(2);
    expect(view?.hours?.zone).toBe("Europe/Berlin");
    expect(view?.all).toBeNull();
    expect(shown(shownPage).map((block) => block.id)).toEqual(["b"]);
    // Without hours the block goes.
    expect(shown(withBookingOffer(page([booking("b", { hours: true })]), null, ctx))).toEqual([]);
    // hours: false never draws them.
    expect(shown(withBookingOffer(page([booking("b")]), null, withHours))).toEqual([]);
  });

  it("says that the hours are opening hours only when the reader of the answer said so (programme D4 item 3)", () => {
    const read = readBookingHours(hours);
    if (!read) throw new Error("no hours");
    const week = (given: typeof read) => bookingView(withBookingOffer(page([booking("b", { hours: true })]), null, { ...ctx, hours: given }).blocks[0]!)?.hours;
    expect(week({ ...read, opening: true })?.opening).toBe(true);
    // Every other page keeps the week it had, without the key.
    expect(Object.keys(week(read) ?? {})).toEqual(["zone", "groups"]);
    // What SQL hands out beside the week is not read here: the page's loader decides (`opening` is days there).
    expect(Object.keys(readBookingHours({ ...hours, opening: [] }) ?? {})).toEqual(["timeZone", "days"]);
  });

  it("never trusts a `live` part that came with the page", () => {
    const forged = { ...booking("b"), live: { rows: [{ id: "x", title: "fake", minutes: [30], price: null, places: [], href: "https://evil.example" }], hours: null, all: null } } as Block;
    expect(shown(withBookingOffer(page([forged]), null, ctx))).toEqual([]);
    expect(blocksShownNow([forged], NOW).map((block) => block.id)).toEqual(["b"]);
  });
});

describe("withBookingOffer with an offer", () => {
  const live = readBookingOffer(offer());
  if (!live) throw new Error("fixture offer must read");

  it("puts one derived action first among the opening links and names it in the bar", () => {
    const shownPage = withBookingOffer(page([text("intro"), link("a"), link("b"), header("h"), link("c")]), live, ctx);
    expect(ids(shownPage)).toEqual(["intro", BOOKING_ACTION_ID, "a", "b", "h", "c"]);
    const action = shownPage.blocks[1] as BlockOf<"link">;
    expect(action).toMatchObject({ type: "link", title: "Termin buchen", url: "/mila/termin", icon: "calendar", barLabel: "Buchen", subtitle: "Freie Zeiten ansehen", visible: true });
    expect(shownPage.profile.barAction).toBe(BOOKING_ACTION_ID);
    expect(bookingBarLink(shownPage)).toBeNull();
  });

  it("opens an empty first section with it", () => {
    const shownPage = withBookingOffer(page([header("h"), link("c")]), live, ctx);
    expect(ids(shownPage)).toEqual([BOOKING_ACTION_ID, "h", "c"]);
  });

  it("with a full opening section is only the bar's action", () => {
    expect(HERO_LINKS).toBe(3);
    const shownPage = withBookingOffer(page([link("a"), link("b"), link("c"), header("h")]), live, ctx);
    expect(ids(shownPage)).toEqual(["a", "b", "c", "h"]);
    expect(shownPage.profile.barAction).toBe(BOOKING_ACTION_ID);
    expect(bookingBarLink(shownPage)?.title).toBe("Termin buchen");
  });

  it("leaves the creator's own bar action alone", () => {
    const shownPage = withBookingOffer(page([link("a"), link("b"), link("c")], { barAction: "b" }), live, ctx);
    expect(shownPage.profile.barAction).toBe("b");
    expect(bookingBarLink(shownPage)).toBeNull();
  });

  it("is not derived when the creator links the route already, or switched it off", () => {
    const own = page([link("own", "/mila/termin"), link("a")]);
    expect(ids(withBookingOffer(own, live, ctx))).toEqual(["own", "a"]);
    const off = readBookingOffer(offer({ pageAction: false }));
    expect(ids(withBookingOffer(page([link("a")]), off, ctx))).toEqual(["a"]);
  });

  it("draws the block's rows from the live offer, the services it names in its order", () => {
    const shownPage = withBookingOffer(page([booking("b", { title: "Termine", services: [SERVICE_B, SERVICE_A] })]), live, ctx);
    const view = bookingView(shownPage.blocks.find((block) => block.id === "b")!);
    expect(view?.rows.map((row) => row.title)).toEqual(["Erstgespräch", "Massage"]);
    const [first, second] = view?.rows ?? [];
    // One option: straight to step 2 with the option set.
    expect(first).toMatchObject({ minutes: [30], price: { kind: "free" }, places: ["video"], href: `/mila/termin?service=${SERVICE_B}&place=${VIDEO}&minutes=30` });
    expect(second).toMatchObject({ minutes: [60, 90], price: { kind: "amount", cents: 6900, currency: "EUR", from: true }, places: ["studio", "visit"], href: `/mila/termin?service=${SERVICE_A}` });
  });

  it("draws every service without a list, and prices on request as such", () => {
    const shownPage = withBookingOffer(page([booking("b")]), live, ctx);
    const rows = bookingView(shownPage.blocks.find((block) => block.id === "b")!)?.rows ?? [];
    expect(rows.map((row) => row.id)).toEqual([SERVICE_A, SERVICE_B, SERVICE_C]);
    expect(rows[2]?.price).toEqual({ kind: "request" });
  });

  it("offers the block's foot action only while no hero action leads there (one entry per kind)", () => {
    const view = (value: Page) => bookingView(value.blocks.find((block) => block.id === "b")!);
    // The derived action stands in the opening links: no foot.
    expect(view(withBookingOffer(page([link("a"), booking("b")]), live, ctx))?.all).toBeNull();
    // The creator's own link there: no foot.
    expect(view(withBookingOffer(page([link("own", "/mila/termin"), booking("b")]), live, ctx))?.all).toBeNull();
    // Only in the bar (full section) or switched off: the block carries "Alle freien Termine".
    expect(view(withBookingOffer(page([link("a"), link("b2"), link("c"), booking("b")]), live, ctx))?.all).toBe("/mila/termin");
    expect(view(withBookingOffer(page([booking("b")]), readBookingOffer(offer({ pageAction: false })), ctx))?.all).toBe("/mila/termin");
  });

  it("draws one booking block at most", () => {
    const shownPage = withBookingOffer(page([booking("b1"), text("t"), booking("b2")]), live, ctx);
    expect(shown(shownPage).filter((block) => block.type === "booking").map((block) => block.id)).toEqual(["b1"]);
    expect(shown(shownPage).filter((block) => block.id === BOOKING_ACTION_ID)).toHaveLength(1);
  });

  it("drops a block whose named services are all gone, unless it shows hours", () => {
    const gone = withBookingOffer(page([booking("b", { services: ["44444444-4444-4444-8444-444444444444"] })]), live, ctx);
    expect(shown(gone).some((block) => block.type === "booking")).toBe(false);
    const kept = withBookingOffer(page([booking("b", { services: ["44444444-4444-4444-8444-444444444444"], hours: true })]), live, { ...ctx, hours: readBookingHours(hours) });
    expect(shown(kept).some((block) => block.type === "booking")).toBe(true);
  });

  it("writes nothing into the page it was given", () => {
    const given = page([link("a"), booking("b"), contact()]);
    const before = JSON.stringify(given);
    withBookingOffer(given, live, ctx);
    withBookingOffer(given, null, ctx);
    expect(JSON.stringify(given)).toBe(before);
  });

  it("derives one action at most, also when applied twice", () => {
    const once = withBookingOffer(page([link("a")]), live, ctx);
    const twice = withBookingOffer(once, live, ctx);
    expect(twice.blocks.filter((block) => block.id === BOOKING_ACTION_ID)).toHaveLength(1);
    // And it leaves again once the offer is gone.
    expect(ids(withBookingOffer(once, null, ctx))).toEqual(["a"]);
    expect(withBookingOffer(once, null, ctx).profile.barAction).toBeUndefined();
  });
});

describe("the subpaths stay free of Zod", () => {
  it("import no Zod value", () => {
    for (const file of ["booking.ts", "booking-merge.ts"]) {
      const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      expect(source, file).not.toMatch(/from "zod"/);
      expect(source, file).not.toMatch(/^import (?!type)[^;]*from "\.\/schema"/m);
    }
  });
  it("are published as @linkyo/blocks/booking and @linkyo/blocks/booking-merge and not from the index", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { exports: Record<string, string> };
    expect(pkg.exports["./booking"]).toBe("./src/booking.ts");
    expect(pkg.exports["./booking-merge"]).toBe("./src/booking-merge.ts");
    expect(readFileSync(new URL("../src/index.ts", import.meta.url), "utf8")).not.toMatch(/booking/);
  });
  it("keep the merge out of the module every page loads (a bundler keeps one copy of a module with every export used)", () => {
    const source = readFileSync(new URL("../src/booking.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/export function (withBookingOffer|hoursGroups|isBookingAddress)/);
    expect(source).not.toMatch(/from "\.\/booking-merge"/);
  });
});
