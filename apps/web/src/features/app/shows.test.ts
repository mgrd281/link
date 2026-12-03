import type { Block, BlockOf } from "@linkyo/blocks";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { clientMessages } from "@/i18n/client-messages";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { headersOffPage, leavesSoon, reusedShow, showsState, withoutEndedShows, type Show } from "./shows";

// Past events leave the page by themselves (ADR 0097): what the dashboard says about them. A show has ended once its
// day is over everywhere on Earth, at 12:00 UTC on the next day.

/** 7 December 2026, 00:00 UTC: shows on 5 December have ended (6 December, 12:00 UTC), later ones have not. */
const NOW = new Date("2026-12-07T00:00:00.000Z");
const ENDED = "2026-12-05";
const DEC = "2026-12-20";
const JAN = "2027-01-10";

const show = (date: string, city = "Leipzig"): Show => ({ date, city, venue: "Werk 2", url: `https://tickets.example/${city}`, status: "few" });

const events = (id: string, dates: readonly string[], title?: string): BlockOf<"events"> => ({
  id,
  type: "events",
  visible: true,
  highlight: false,
  items: dates.map((date) => show(date)),
  ...(title === undefined ? {} : { title }),
});

const header = (id: string, options: { action?: { label: string; url: string }; visible?: boolean } = {}): BlockOf<"header"> => ({
  id,
  type: "header",
  visible: options.visible ?? true,
  highlight: false,
  title: "Tour",
  ...(options.action ? { action: options.action } : {}),
});

const link = (id: string): BlockOf<"link"> => ({ id, type: "link", visible: true, highlight: false, title: "Shop", url: "https://shop.example" });
const newsletter = (id: string): BlockOf<"newsletter"> => ({ id, type: "newsletter", visible: true, highlight: false, title: "Newsletter" });

const DEMO = { dropNewsletters: false };
const REAL = { dropNewsletters: true };
const off = (blocks: readonly Block[], options = DEMO, now = NOW): string[] => [...headersOffPage(blocks, now, options)].sort();

function inZone<T>(zone: string, run: () => T): T {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

describe("showsState", () => {
  it("is null for any other block, and for events of which no show has ended", () => {
    expect(showsState(link("shop"), NOW)).toBeNull();
    expect(showsState(header("tour"), NOW)).toBeNull();
    expect(showsState(events("dates", [DEC, JAN]), NOW)).toBeNull();
    // A show without a date yet has not ended.
    expect(showsState(events("dates", ["", DEC]), NOW)).toBeNull();
  });

  it("counts n of m ended", () => {
    expect(showsState(events("dates", [ENDED, DEC, JAN]), NOW)).toEqual({ ended: 1, all: false });
    expect(showsState(events("dates", [ENDED, "2026-11-28", JAN]), NOW)).toEqual({ ended: 2, all: false });
    expect(showsState(events("dates", [ENDED, ""]), NOW)).toEqual({ ended: 1, all: false });
  });

  it("says when every show has ended", () => {
    expect(showsState(events("dates", [ENDED, "2026-11-28"]), NOW)).toEqual({ ended: 2, all: true });
    expect(showsState(events("dates", [ENDED]), NOW)).toEqual({ ended: 1, all: true });
  });

  it("turns at 12:00 UTC on the day after the show", () => {
    expect(showsState(events("dates", [ENDED]), new Date("2026-12-06T11:59:59.999Z"))).toBeNull();
    expect(showsState(events("dates", [ENDED]), new Date("2026-12-06T12:00:00.000Z"))).toEqual({ ended: 1, all: true });
  });
});

describe("withoutEndedShows", () => {
  it("keeps the shows that have not ended, in their order, and the undated ones", () => {
    const items = [show(DEC, "Wien"), show(ENDED, "Graz"), show("", "Linz"), show(JAN, "Bern"), show("2026-11-28", "Köln")];
    expect(withoutEndedShows(items, NOW).map((item) => item.city)).toEqual(["Wien", "Linz", "Bern"]);
  });

  it("keeps a date that is no real day (the form asks for it), and works on any item with a date", () => {
    expect(withoutEndedShows([{ date: "2026-02-30" }, { date: "x" }, { date: ENDED }], NOW)).toEqual([{ date: "2026-02-30" }, { date: "x" }]);
    expect(withoutEndedShows([], NOW)).toEqual([]);
  });
});

describe("reusedShow", () => {
  it("clears the date and the ticket link, puts it on sale, and keeps name, city, venue, time and picture", () => {
    const image = { src: "/media/u/poster.webp", alt: "Poster" };
    const past: Show = { date: ENDED, city: "Leipzig", venue: "Werk 2", url: "https://tickets.example/old", status: "soldout", name: "Release night", time: "20:00", image };
    expect(reusedShow(past)).toEqual({ date: "", city: "Leipzig", venue: "Werk 2", url: "", status: "onsale", name: "Release night", time: "20:00", image });
  });

  it("adds nothing a show did not have, and leaves the past show as it was", () => {
    const past = show(ENDED);
    const copy = reusedShow(past);
    expect(copy).toEqual({ date: "", city: "Leipzig", venue: "Werk 2", url: "", status: "onsale" });
    expect(Object.keys(copy).sort()).toEqual(["city", "date", "status", "url", "venue"]);
    expect(copy).not.toBe(past);
    expect(past).toEqual(show(ENDED));
  });
});

describe("headersOffPage", () => {
  it("lists a header whose section held only shows that have ended", () => {
    expect(off([header("tour"), events("dates", [ENDED, "2026-11-28"])])).toEqual(["tour"]);
    expect(off([header("tour"), events("dates", [ENDED]), events("more", ["2026-11-28"])])).toEqual(["tour"]);
    // Only that header: the next section has content.
    expect(off([header("tour"), events("dates", [ENDED]), header("more"), link("shop")])).toEqual(["tour"]);
    expect(off([header("a"), events("one", [ENDED]), header("b"), events("two", [ENDED, "2026-11-01"])])).toEqual(["a", "b"]);
  });

  it("does not list a header that still has anything under it", () => {
    expect(off([header("tour"), events("dates", [ENDED, DEC])])).toEqual([]);
    expect(off([header("tour"), events("dates", [ENDED]), link("shop")])).toEqual([]);
    expect(off([header("tour"), events("dates", ["", ENDED])])).toEqual([]);
  });

  it("does not list a header with a section action of its own: it stays on the page with its button", () => {
    const action = { label: "All dates", url: "https://tickets.example/all" };
    expect(off([header("tour", { action }), events("dates", [ENDED])])).toEqual([]);
    // Words or address blank: no action, nothing would be drawn under the title.
    expect(off([header("tour", { action: { label: " ", url: action.url } }), events("dates", [ENDED])])).toEqual(["tour"]);
    expect(off([header("tour", { action: { label: action.label, url: "" } }), events("dates", [ENDED])])).toEqual(["tour"]);
  });

  it("does not list a header its owner switched off, scheduled out or left empty", () => {
    expect(off([header("tour", { visible: false }), events("dates", [ENDED])])).toEqual([]);
    const later: Block = { ...header("tour"), schedule: { from: "2027-01-01T00:00:00.000Z" } };
    expect(off([later, events("dates", [ENDED])])).toEqual([]);
    expect(off([header("tour")])).toEqual([]);
    expect(off([header("tour"), header("more"), link("shop")])).toEqual([]);
  });

  it("ends a section where the page does: at a block with its own title", () => {
    // The titled block starts its own section, so the header above it held only the ended shows.
    expect(off([header("tour"), events("dates", [ENDED]), events("later", [DEC], "Next year")])).toEqual(["tour"]);
    // An events block with its own title that ended takes only itself away.
    expect(off([header("tour"), link("shop"), events("dates", [ENDED], "Shows")])).toEqual([]);
  });

  it("leaves newsletters out first on a real account, whose public page does not draw them", () => {
    const blocks = [header("tour"), newsletter("news"), events("dates", [ENDED])];
    expect(off(blocks, DEMO)).toEqual([]);
    expect(off(blocks, REAL)).toEqual(["tour"]);
    // Anything else under it still keeps it.
    expect(off([...blocks, link("shop")], REAL)).toEqual([]);
  });

  it("reads the instant it is given", () => {
    const blocks = [header("tour"), events("dates", [ENDED])];
    expect(off(blocks, DEMO, new Date("2026-12-06T11:59:59.999Z"))).toEqual([]);
    expect(off(blocks, DEMO, new Date("2026-12-06T12:00:00.000Z"))).toEqual(["tour"]);
  });
});

describe("leavesSoon", () => {
  it("switches zones for real", () => {
    const offsets = ["Europe/Berlin", "Pacific/Kiritimati", "America/New_York"].map((zone) => inZone(zone, () => new Date(2026, 11, 5).getTimezoneOffset()));
    expect(offsets).toEqual([-60, -840, 300]);
  });

  it("Berlin: yesterday's show, at 10:00 local, leaves today at 13:00", () =>
    inZone("Europe/Berlin", () => {
      const now = new Date("2026-12-06T09:00:00.000Z");
      expect(now.getHours()).toBe(10);
      const soon = leavesSoon({ date: "2026-12-05" }, now);
      expect(soon).toEqual({ end: Date.UTC(2026, 11, 6, 12), day: "today" });
      const end = new Date(soon?.end ?? 0);
      expect([end.getDate(), end.getHours(), end.getMinutes()]).toEqual([6, 13, 0]);
      // In summer the same end is 14:00 local.
      const summer = leavesSoon({ date: "2027-07-05" }, new Date("2027-07-06T08:00:00.000Z"));
      expect(new Date(summer?.end ?? 0).getHours()).toBe(14);
      expect(summer?.day).toBe("today");
    }));

  it("Berlin: once it has left, and for a show today or later, there is nothing to say", () =>
    inZone("Europe/Berlin", () => {
      expect(leavesSoon({ date: "2026-12-05" }, new Date("2026-12-06T12:00:00.000Z"))).toBeNull();
      expect(leavesSoon({ date: "2026-12-04" }, new Date("2026-12-06T09:00:00.000Z"))).toBeNull();
      expect(leavesSoon({ date: "2026-12-06" }, new Date("2026-12-06T09:00:00.000Z"))).toBeNull();
      expect(leavesSoon({ date: "2026-12-24" }, new Date("2026-12-06T09:00:00.000Z"))).toBeNull();
      // Just after local midnight the show of the day before is "yesterday" already.
      expect(leavesSoon({ date: "2026-12-05" }, new Date("2026-12-05T22:59:59.999Z"))).toBeNull();
      expect(leavesSoon({ date: "2026-12-05" }, new Date("2026-12-05T23:00:00.000Z"))?.day).toBe("today");
    }));

  it("Kiritimati (UTC+14): the end falls on the next local day", () =>
    inZone("Pacific/Kiritimati", () => {
      // 6 December, 01:00 local: the show of 5 December leaves at 12:00 UTC, which is 7 December, 02:00 there.
      const now = new Date("2026-12-05T11:00:00.000Z");
      expect([now.getDate(), now.getHours()]).toEqual([6, 1]);
      const soon = leavesSoon({ date: "2026-12-05" }, now);
      expect(soon).toEqual({ end: Date.UTC(2026, 11, 6, 12), day: "tomorrow" });
      const end = new Date(soon?.end ?? 0);
      expect([end.getDate(), end.getHours()]).toEqual([7, 2]);
      // The show of 4 December leaves at 02:00 the same local morning.
      expect(leavesSoon({ date: "2026-12-04" }, now)).toEqual({ end: Date.UTC(2026, 11, 5, 12), day: "today" });
      // The 6th is today there: no hint for it.
      expect(leavesSoon({ date: "2026-12-06" }, now)).toBeNull();
    }));

  it("New York: yesterday's show leaves at 07:00 local, and before local midnight it is still today's", () =>
    inZone("America/New_York", () => {
      const morning = new Date("2026-12-06T10:00:00.000Z");
      expect(morning.getHours()).toBe(5);
      const soon = leavesSoon({ date: "2026-12-05" }, morning);
      expect(soon).toEqual({ end: Date.UTC(2026, 11, 6, 12), day: "today" });
      expect(new Date(soon?.end ?? 0).getHours()).toBe(7);
      // 23:00 on 5 December in New York: the show is today's, no hint.
      expect(leavesSoon({ date: "2026-12-05" }, new Date("2026-12-06T04:00:00.000Z"))).toBeNull();
      // From 07:00 it has ended.
      expect(leavesSoon({ date: "2026-12-05" }, new Date("2026-12-06T12:00:00.000Z"))).toBeNull();
    }));

  it("is null for a date that is no real day", () =>
    inZone("Europe/Berlin", () => {
      for (const date of ["", "2026-02-30", "2026-12-5"]) expect(leavesSoon({ date }, new Date("2026-12-06T09:00:00.000Z")), date).toBeNull();
    }));
});

describe("the Page list's words (app.shows)", () => {
  const FILES = { de, en, ar } as const;
  const KEYS = ["showsPast", "showsAllPast", "headerShowsPast"] as const;

  it("exist in de, en and ar and format for every count", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const errors: string[] = [];
      const t = createTranslator({ locale, messages: FILES[locale], namespace: "app.shows", onError: (error) => errors.push(error.message) });
      for (const count of [1, 2, 3, 11, 100]) {
        const text = t("showsPast", { count });
        expect(text, `${locale} ${String(count)}`).not.toMatch(/[{}]/);
        expect(text.trim(), `${locale} ${String(count)}`).not.toBe("");
      }
      expect(t("showsAllPast").trim()).not.toBe("");
      expect(t("headerShowsPast").trim()).not.toBe("");
      expect(errors, locale).toEqual([]);
    }
    expect(Object.keys(de.app.shows).sort()).toEqual([...KEYS].sort());
  });

  it("count in German and English, and give Arabic all six plural forms", () => {
    expect(createTranslator({ locale: "de", messages: de, namespace: "app.shows" })("showsPast", { count: 1 })).toBe("1 Show vorbei");
    expect(createTranslator({ locale: "de", messages: de, namespace: "app.shows" })("showsPast", { count: 3 })).toBe("3 Shows vorbei");
    expect(createTranslator({ locale: "en", messages: en, namespace: "app.shows" })("showsPast", { count: 2 })).toBe("2 shows over");
    const plural = ar.app.shows.showsPast;
    for (const form of ["zero", "one", "two", "few", "many", "other"]) expect(plural, form).toMatch(new RegExp(`\\b${form} \\{`));
    const t = createTranslator({ locale: "ar", messages: ar, namespace: "app.shows" });
    const texts = [1, 2, 3, 11, 100].map((count) => t("showsPast", { count }));
    // one, two, few, many and other read differently; Western digits, as everywhere in the dashboard.
    expect(new Set(texts).size).toBe(5);
    for (const text of texts) expect(text).not.toMatch(/[٠-٩]/);
  });

  it("stay out of the website's words and reach the dashboard and the team area, where the Page list is", () => {
    for (const [locale, messages] of Object.entries(FILES)) {
      const all = messages as unknown as Parameters<typeof clientMessages>[0];
      const app = (group: Parameters<typeof clientMessages>[1]) => (clientMessages(all, group) as { app?: Record<string, unknown> }).app;
      expect(app("site")?.shows, locale).toBeUndefined();
      expect(app("app")?.shows, locale).toEqual(messages.app.shows);
      expect(app("admin")?.shows, locale).toEqual(messages.app.shows);
    }
  });
});
