import type { Block, BlockOf } from "@linkyo/blocks";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { TooltipProvider } from "@linkyo/ui";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
// The form reads the page it is edited on and the kind of page; neither matters to the words below.
vi.mock("./site-context", () => ({ useSite: () => ({ doc: { blocks: [] }, site: {} }) }));
// The artist's panel above the shows has a status line and tests of its own (event-feeds/feed-panel.test.ts).
vi.mock("./event-feeds/site-feed-panel", () => ({ SiteFeedPanel: () => null }));

import { BlockForm } from "./block-form";
import { canCopyShow, pastShowsRemoval, showDateHint, withShowCopy } from "./shows";
import type { FieldErrors } from "./page-rules";

const FILES = { de, en, ar } as const;
/** A missing word or an ICU error fails the test, as it would show a key on the page. */
const fail = (error: Error) => {
  throw error;
};
const base = { visible: true, highlight: false } as const;
const gallery: BlockOf<"gallery"> = { ...base, id: "gallery", type: "gallery", images: [{ src: "https://media.example.com/m/a.jpg", alt: "" }] };

type Show = BlockOf<"events">["items"][number];
const show = (patch: Partial<Show> = {}): Show => ({ date: "2027-07-03", time: "20:00", city: "Leipzig", venue: "Werk 2", url: "https://tickets.example.com/leipzig", status: "onsale", ...patch });
const shows = (count: number): Show[] => Array.from({ length: count }, (_, index) => show({ city: `Stadt ${String(index + 1)}` }));
const events = (items: Show[]): BlockOf<"events"> => ({ ...base, id: "tour", type: "events", items });

const markup = (block: Block, errors: FieldErrors, locale: keyof typeof FILES = "de", timeZone = "Europe/Berlin") =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: FILES[locale],
      timeZone,
      onError: fail,
      children: createElement(TooltipProvider, { children: createElement(BlockForm, { block, onChange: () => undefined, errors }) }),
    }),
  );

/** ADR 0096: the caps of the list blocks, in the form's words, with the number from rules.ts. */
describe("the block form and the caps of the list blocks", () => {
  it("says how many photos a gallery holds", () => {
    expect(MAX_GALLERY_IMAGES).toBe(50);
    expect(markup(gallery, {})).toContain("Bis zu 50 Fotos. Deine Vorlage zeigt sie als Reihe oder Raster.");
    expect(markup(gallery, {}, "en")).toContain("Up to 50 photos. Your template shows them as a row or a grid.");
    expect(markup(gallery, {}, "ar")).toContain("حتى 50 صورة. يعرضها قالبك في صف أو شبكة.");
  });

  it("names the cap of a gallery that is over it, in place of the hint", () => {
    const html = markup(gallery, { images: "limits.galleryTooMany" });
    expect(html).toContain("Eine Galerie fasst höchstens 50 Fotos.");
    expect(html).not.toContain("Bis zu 50 Fotos");
    expect(markup(gallery, { images: "limits.galleryTooMany" }, "ar")).toContain("يتسع المعرض لـ 50 صورة على الأكثر.");
  });

  it("has the words for an events block over its cap, with its number, in every language", () => {
    expect(MAX_EVENT_DATES).toBe(100);
    const words = (locale: keyof typeof FILES) =>
      createTranslator({ locale, messages: FILES[locale], namespace: "app.limits", onError: fail })("eventsTooMany", { max: MAX_EVENT_DATES });
    expect(words("de")).toBe("Ein Events-Block fasst höchstens 100 Shows. Entferne vergangene oder leg einen zweiten Block an.");
    expect(words("en")).toBe("An events block holds at most 100 shows. Remove past ones or add a second block.");
    expect(words("ar")).toBe("تتسع كتلة الفعاليات لـ 100 عرض على الأكثر. احذف العروض السابقة أو أضف كتلة ثانية.");
  });

  it("names the cap of an events block that is over it, in place of the count of shows", () => {
    const html = markup(events(shows(101)), { items: "limits.eventsTooMany" });
    expect(html).toContain("Ein Events-Block fasst höchstens 100 Shows.");
    expect(html).not.toContain("101 von 100 Shows");
  });
});

/** ADR 0096: the events editor holds up to 100 shows, so it counts them, sorts them and folds the list from six. */
describe("the events form", () => {
  it("has a Shows section that counts the shows against the cap", () => {
    expect(markup(events(shows(1)), {})).toContain("1 von 100 Shows");
    expect(markup(events(shows(12)), {}, "en")).toContain("12 of 100 shows");
    expect(markup(events(shows(12)), {}, "ar")).toContain("12 من 100 عرض");
    expect(markup(events(shows(1)), {})).toMatch(/<legend[^>]*>.*Shows.*<\/legend>/);
  });

  it("offers Sort by date from two shows", () => {
    expect(markup(events(shows(1)), {})).not.toContain("Nach Datum sortieren");
    expect(markup(events(shows(2)), {})).toContain("Nach Datum sortieren");
    expect(markup(events(shows(2)), {}, "ar")).toContain("ترتيب حسب التاريخ");
    // Its status region is on the page with the button, empty until a sort, so the first "Sorted" is read out.
    expect(markup(events(shows(2)), {})).toContain('<p role="status" class="sr-only"></p>');
    expect(markup(events(shows(1)), {})).not.toContain('role="status"');
  });

  it("says the block is full in place of Add show at 100 shows", () => {
    const full = markup(events(shows(100)), {});
    expect(full).toContain("Mehr Shows passen nicht in diesen Block. Für weitere Termine leg einen zweiten Events-Block an.");
    expect(full).not.toContain("Show hinzufügen");
    expect(markup(events(shows(99)), {})).toContain("Show hinzufügen");
  });

  it("keeps every show open below six shows, as before", () => {
    const html = markup(events(shows(5)), {});
    expect(html).not.toContain("aria-expanded");
    expect(html.match(/type="date"/g)).toHaveLength(5);
  });

  it("folds from six shows: one row each with day, time, city and status, no fields mounted", () => {
    const items = [...shows(5), show({ name: "Release-Nacht", city: "Leipzig", status: "soldout" })];
    const html = markup(events(items), {});
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(6);
    expect(html).not.toContain('type="date"');
    expect(html).toContain("Release-Nacht");
    expect(html).toContain("Sa., 3. Juli 2027 · 20:00 · <bdi>Leipzig</bdi> · Ausverkauft");
    // "On sale" is the usual state and is not repeated in every row.
    expect(html).toContain("Sa., 3. Juli 2027 · 20:00 · <bdi>Stadt 1</bdi></span>");
    expect(markup(events(items), {}, "en")).toContain("Sat, Jul 3, 2027 · 20:00 · <bdi>Leipzig</bdi> · Sold out");
    expect(markup(events(items), {}, "ar")).toContain("السبت، 3 يوليو 2027 · 20:00 · <bdi>Leipzig</bdi> · نفدت");
  });

  it("names the day the creator typed, whatever the time zone (no day earlier or later)", () => {
    const items = [...shows(5), show({ date: "2027-01-01", time: undefined, city: "Wien" })];
    // Noon UTC is already the next day at UTC+14 and still the day before at UTC−11: the row keeps the typed day.
    expect(markup(events(items), {}, "en", "Pacific/Kiritimati")).toContain("Fri, Jan 1, 2027 · <bdi>Wien</bdi>");
    expect(markup(events(items), {}, "en", "Pacific/Pago_Pago")).toContain("Fri, Jan 1, 2027 · <bdi>Wien</bdi>");
  });

  it("tells pasted ticket links apart by their address while they have neither name nor city", () => {
    const pasted = Array.from({ length: 6 }, (_, index) => show({ date: "", time: undefined, city: "", url: `https://www.eventim.de/event/x-${String(index + 10)}/` }));
    const html = markup(events(pasted), {});
    // The address reads left to right in its <bdi>, in a box cut at its start: its end tells the shows apart.
    const address = (text: string) => `<span dir="rtl" class="min-w-0 truncate"><bdi dir="ltr">${text}</bdi></span>`;
    expect(html).toContain(`Noch ohne Datum ·\u00a0</span>${address("eventim.de/event/x-12")}`);
    expect(html).toContain("Show 3");
    expect(markup(events(pasted), {}, "ar")).toContain(`بلا تاريخ بعد ·\u00a0</span>${address("eventim.de/event/x-12")}`);
    // A show with a name is told apart by its name: no address.
    const named = pasted.map((item, index) => (index === 0 ? { ...item, name: "Matinee" } : item));
    expect(markup(events(named), {})).not.toContain(address("eventim.de/event/x-10"));
    expect(markup(events(named), {})).toContain(address("eventim.de/event/x-11"));
  });

  it("says in a folded row what a show still needs, from the form's errors", () => {
    const pasted = Array.from({ length: 6 }, () => show({ date: "", city: "", url: "" }));
    const errors: FieldErrors = { "items.0.date": "required", "items.0.city": "required", "items.3.city": "required", "items.4.url": "invalid" };
    const html = markup(events(pasted), errors);
    expect(html.match(/Datum und Stadt fehlen/g)).toHaveLength(1);
    expect(html.match(/Stadt fehlt/g)).toHaveLength(1);
    expect(html.match(/Bitte prüfen/g)).toHaveLength(1);
    expect(markup(events(pasted), errors, "en")).toContain("Date and city missing");
    expect(markup(events(pasted), errors, "ar")).toContain("التاريخ والمدينة غير محددين");
  });
});

/** Runs `run` with the process (the "browser") in `zone`, as the dashboard's local calendar and clock. */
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

/**
 * ADR 0097: past events leave the page by themselves, and stay in the events sheet, marked, to be removed or copied.
 * 3 December 2026, 10:00 UTC (11:00 in Berlin): 28 November has ended (29 November, 12:00 UTC); 2 December is over in
 * Berlin but not everywhere (until 3 December, 12:00 UTC: 13:00 in Berlin); July 2027 is ahead.
 */
describe("the events sheet and shows that have ended", () => {
  const NOW = new Date("2026-12-03T10:00:00.000Z");
  const ENDED = "2026-11-28";
  const LEAVING = "2026-12-02";
  const AHEAD = "2027-07-03";
  // The form reads the clock at every render.
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const berlin = (block: Block, errors: FieldErrors = {}, locale: keyof typeof FILES = "de") => inZone("Europe/Berlin", () => markup(block, errors, locale));

  describe("its rules", () => {
    it("removes the ended shows and keeps the ones ahead and the undated ones, in their order", () => {
      const items = [show({ date: ENDED, city: "Berlin" }), show({ date: "", city: "Ohne Datum" }), show({ date: AHEAD }), show({ date: "2026-11-30", city: "Hamburg" }), show({ date: "2027-02-30" })];
      const removal = pastShowsRemoval(items, NOW);
      expect(removal?.removed).toBe(2);
      expect(removal?.items).toHaveLength(3);
      // The very shows that stay: nothing else in them changes.
      expect(removal?.items[0]).toBe(items[1]);
      expect(removal?.items[1]).toBe(items[2]);
      expect(removal?.items[2]).toBe(items[4]);
    });

    it("offers the removal only while some shows have ended and some have not", () => {
      expect(pastShowsRemoval([show({ date: AHEAD }), show({ date: "" })], NOW)).toBeNull();
      // Every show ended: the block keeps one show, and the sheet's own Remove deletes the block.
      expect(pastShowsRemoval([show({ date: ENDED }), show({ date: "2025-06-01" })], NOW)).toBeNull();
      // A show ends at 12:00 UTC on the next day, not before.
      expect(pastShowsRemoval([show({ date: LEAVING }), show({ date: AHEAD })], NOW)).toBeNull();
      expect(pastShowsRemoval([show({ date: LEAVING }), show({ date: AHEAD })], new Date("2026-12-03T12:00:00.000Z"))?.removed).toBe(1);
    });

    it("copies a show as a new one at the end, without its date and ticket link, on sale, the rest kept", () => {
      const past = show({ date: ENDED, name: "Release-Nacht", city: "Berlin", venue: "Columbia Halle", time: "19:30", status: "soldout", image: { src: "https://media.example.com/m/b.jpg", alt: "Bühne" } });
      const items = [past, show({ date: AHEAD })];
      const next = withShowCopy(items, past);
      expect(next).toHaveLength(3);
      expect(next?.[0]).toBe(past);
      expect(next?.[1]).toBe(items[1]);
      expect(next?.[2]).toEqual({ ...past, date: "", url: "", status: "onsale" });
      expect(next?.[2]).not.toBe(past);
      // The list the form drew is not changed.
      expect(items).toHaveLength(2);
      expect(past.date).toBe(ENDED);
    });

    it("does not offer the copy once the block holds 100 shows (ADR 0096's cap, like Add show)", () => {
      expect(canCopyShow(MAX_EVENT_DATES - 1)).toBe(true);
      expect(canCopyShow(MAX_EVENT_DATES)).toBe(false);
      const full = Array.from({ length: MAX_EVENT_DATES }, () => show({ date: ENDED }));
      expect(withShowCopy(full, full[0]!)).toBeNull();
      expect(withShowCopy(full.slice(1), full[0]!)).toHaveLength(MAX_EVENT_DATES);
    });

    it("says one thing under a date: the error first, then that the date has passed, then when it leaves", () => {
      inZone("Europe/Berlin", () => {
        // An error wins over both hints.
        expect(showDateHint({ date: ENDED }, NOW, "Bitte ausfüllen.")).toBeNull();
        expect(showDateHint({ date: LEAVING }, NOW, "Bitte ausfüllen.")).toBeNull();
        expect(showDateHint({ date: ENDED }, NOW, undefined)).toEqual({ key: "datePast" });
        expect(showDateHint({ date: LEAVING }, NOW, undefined)).toEqual({ key: "dateLeavesAt", end: Date.UTC(2026, 11, 3, 12), day: "today" });
        // From the instant its day is over everywhere the show is past, and never "leaves" again.
        const end = new Date(Date.UTC(2026, 11, 3, 12));
        expect(showDateHint({ date: LEAVING }, new Date(end.getTime() - 1), undefined)).toMatchObject({ key: "dateLeavesAt" });
        expect(showDateHint({ date: LEAVING }, end, undefined)).toEqual({ key: "datePast" });
        // Nothing to say for a show ahead, today's show, or no date yet.
        expect(showDateHint({ date: AHEAD }, NOW, undefined)).toBeNull();
        expect(showDateHint({ date: "2026-12-03" }, NOW, undefined)).toBeNull();
        expect(showDateHint({ date: "" }, NOW, undefined)).toBeNull();
      });
    });
  });

  describe("its words and controls", () => {
    const mixed = events([show({ date: ENDED, city: "Berlin" }), show({ date: AHEAD, city: "Leipzig" })]);

    it("marks an ended show Past after its name, and explains in a note", () => {
      const html = berlin(mixed);
      expect(html).toContain("Eine Show ist vorbei, sobald ihr Tag überall auf der Welt zu Ende ist. Dann verschwindet sie von selbst von deiner Seite.");
      expect(html).toContain("lucide-info");
      expect(html.match(/>Vorbei<\/span>/g)).toHaveLength(1);
      expect(html).toMatch(/>Berlin<\/p><span class="flex shrink-0"><span class="[^"]*">Vorbei<\/span><\/span>/);
      expect(berlin(mixed, {}, "en")).toContain(">Past</span>");
      expect(berlin(mixed, {}, "ar")).toContain(">انتهى</span>");
    });

    it("offers Remove past shows beside Sort by date, with the count, and has its status region ready, empty", () => {
      const html = berlin(mixed);
      expect(html).toMatch(/<div class="flex flex-wrap items-center gap-x-2 gap-y-3"><button[^>]*>.*?Nach Datum sortieren.*?<\/button><button[^>]*h-control-md[^>]*>.*?Vergangene Show entfernen/);
      expect(html.match(/<p role="status" class="sr-only"><\/p>/g)).toHaveLength(2);
      const three = events([show({ date: ENDED }), show({ date: "2026-11-30" }), show({ date: AHEAD })]);
      expect(berlin(three)).toContain("2 vergangene Shows entfernen");
      expect(berlin(three, {}, "en")).toContain("Remove 2 past shows");
      expect(berlin(three, {}, "ar")).toContain("إزالة العرضين المنتهيين");
    });

    it("offers Copy as a new show first in an ended show, named after the show (WCAG 2.5.3)", () => {
      const html = berlin(mixed);
      expect(html.match(/aria-label="Als neue Show kopieren: Berlin"/g)).toHaveLength(1);
      expect(html).not.toContain("kopieren: Leipzig");
      expect(html).toMatch(/aria-label="Als neue Show kopieren: Berlin"[^>]*>.*?Als neue Show kopieren<\/span><\/button><div class="grid grid-cols-2 gap-4">/);
      expect(berlin(mixed, {}, "en")).toContain('aria-label="Copy as a new show: Berlin"');
      expect(berlin(mixed, {}, "ar")).toContain('aria-label="نسخ إلى عرض جديد: Berlin"');
    });

    it("says under an ended show's date that it has passed, the date then as wide as the row", () => {
      const html = berlin(mixed);
      expect(html.match(/Dieses Datum ist vorbei\. Die Show erscheint nicht auf deiner Seite\./g)).toHaveLength(1);
      expect(html.match(/col-span-2/g)).toHaveLength(1);
      expect(berlin(mixed, {}, "en")).toContain("This date has passed. The show won&#x27;t appear on your page.");
    });

    it("lets an error win over the hint", () => {
      const html = berlin(mixed, { "items.0.date": "required" });
      expect(html).not.toContain("Dieses Datum ist vorbei");
      expect(html).toContain('aria-invalid="true"');
    });

    it("says at what time a show whose day is over here leaves the page, on the browser's clock", () => {
      const leaving = events([show({ date: LEAVING, city: "Dresden" }), show({ date: AHEAD })]);
      expect(berlin(leaving)).toContain("Verschwindet heute um 13:00 von deiner Seite, wenn ihr Tag überall auf der Welt vorbei ist.");
      expect(berlin(leaving, {}, "en")).toContain("Leaves your page today at 1:00 PM, once its day is over everywhere in the world.");
      expect(berlin(leaving, {}, "ar")).toContain("يختفي من صفحتك اليوم الساعة 1:00 م، حين ينقضي يومه في كل مكان في العالم.");
      // East of UTC+12 the day of 3 December is over at 00:00 local; it leaves the next morning there.
      const kiritimati = inZone("Pacific/Kiritimati", () => markup(events([show({ date: "2026-12-03" })]), {}));
      expect(kiritimati).toContain("Verschwindet morgen um 2:00 von deiner Seite");
      // Not ended yet, so no Past mark, no note and nothing to remove or copy.
      const html = berlin(leaving);
      expect(html).not.toContain("Vorbei<");
      expect(html).not.toContain("lucide-info");
      expect(html).not.toContain("kopieren");
    });

    it("once every show has ended: the other note, a copy for each show, nothing to remove", () => {
      const html = berlin(events([show({ date: ENDED, city: "Berlin" }), show({ date: "2026-11-30", city: "Hamburg" })]));
      expect(html).toContain("Alle Shows sind vorbei, deshalb steht dieser Block gerade nicht auf deiner Seite.");
      expect(html).not.toContain("Eine Show ist vorbei, sobald");
      expect(html).not.toContain("vergangene Show");
      expect(html.match(/aria-label="Als neue Show kopieren: (Berlin|Hamburg)"/g)).toHaveLength(2);
      expect(html.match(/>Vorbei<\/span>/g)).toHaveLength(2);
      // Only Sort's status region: the removal's comes with its button.
      expect(html.match(/role="status"/g)).toHaveLength(1);
    });

    it("adds nothing while no show has ended", () => {
      const html = berlin(events([show({ date: AHEAD }), show({ date: "" })]));
      for (const word of ["Vorbei", "lucide-info", "entfernen<", "kopieren", "col-span-2"]) expect(html).not.toContain(word);
      expect(html.match(/role="status"/g)).toHaveLength(1);
    });

    it("marks the ended shows in a folded list, inside each row's toggle, after the name", () => {
      const items = [show({ date: ENDED, city: "Berlin" }), ...shows(5), show({ date: "2026-11-30", city: "Hamburg" })];
      const html = berlin(events(items));
      expect(html.match(/aria-expanded="false"/g)).toHaveLength(7);
      const toggles = html.split('<button type="button" aria-expanded="false"').slice(1).map((part) => part.slice(0, part.indexOf("</button>")));
      const marked = toggles.filter((toggle) => toggle.includes(">Vorbei</span>"));
      expect(marked).toHaveLength(2);
      for (const toggle of marked) expect(toggle).toMatch(/>(Berlin|Hamburg)<\/span><span class="flex shrink-0"><span class="[^"]*">Vorbei<\/span><\/span><\/span><span class="truncate/);
    });

    it("uses only the console's semantic classes, no shadow and no underline", () => {
      const html = berlin(events([show({ date: ENDED }), show({ date: LEAVING }), show({ date: AHEAD })]));
      expect(html).not.toMatch(/\b(?:teal|gray|tint|white|ink)-/);
      expect(html).not.toMatch(/shadow|underline/);
    });
  });
});

/**
 * ADR 0099: a release date in the future makes the page count down to it. The music sheet says so under the date and,
 * only while the date is to come, offers the pre-save switch. 2 February 2027, 10:00 in Berlin.
 */
describe("the music sheet and its release date", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2027-02-02T09:00:00.000Z"), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const music = (patch: Partial<BlockOf<"music">> = {}): BlockOf<"music"> => ({
    ...base,
    id: "release",
    type: "music",
    title: "Mitternachtsblau",
    artist: "Nela Voss",
    kind: "single",
    cover: { src: "https://media.example.com/m/cover.jpg", alt: "" },
    links: [{ platform: "spotify", url: "https://open.spotify.com/album/1" }],
    ...patch,
  });
  const PRESAVE = "Links führen zu Pre-Save-Seiten";

  it("explains the date while there is none or it has come, and offers no pre-save switch", () => {
    for (const releaseDate of [undefined, "2027-02-02", "2026-11-20"]) {
      const html = markup(music(releaseDate === undefined ? {} : { releaseDate }), {});
      expect(html, String(releaseDate)).toContain("Optional. Liegt es in der Zukunft, zeigt deine Seite bis dahin das Datum und die Tage bis zum Erscheinen.");
      expect(html, String(releaseDate)).not.toContain("Bis zum Erscheinen zeigt");
      expect(html, String(releaseDate)).not.toContain(PRESAVE);
      // The only switch is Hervorheben's.
      expect(html.match(/role="switch"/g), String(releaseDate)).toHaveLength(1);
    }
    // A stored switch stays inert after the release (the page ignores it), and stays stored: hidden, not cleared.
    expect(markup(music({ releaseDate: "2026-11-20", presave: true }), {})).not.toContain(PRESAVE);
  });

  it("from tomorrow on: what the page shows until then, and the pre-save switch, off by default", () => {
    for (const releaseDate of ["2027-02-03", "2027-02-05", "2028-02-05"]) {
      const html = markup(music({ releaseDate }), {});
      expect(html, releaseDate).toContain("Bis zum Erscheinen zeigt deine Seite das Datum und die verbleibenden Tage, danach „Jetzt erhältlich“.");
      expect(html, releaseDate).toContain(PRESAVE);
      expect(html, releaseDate).toContain("Schalte es nur ein, wenn sie wirklich zu Pre-Save-Seiten führen");
    }
    const off = markup(music({ releaseDate: "2027-02-05" }), {});
    const on = markup(music({ releaseDate: "2027-02-05", presave: true }), {});
    const switchOf = (html: string) => /role="switch"[^>]*aria-checked="(true|false)"/.exec(html.slice(html.indexOf(PRESAVE)))?.[1];
    expect(switchOf(off)).toBe("false");
    expect(switchOf(on)).toBe("true");
    expect(markup(music({ releaseDate: "2027-02-05" }), {}, "en")).toContain("Links lead to pre-save pages");
    expect(markup(music({ releaseDate: "2027-02-05" }), {}, "ar")).toContain("الروابط تؤدي إلى صفحات الحفظ المسبق");
    expect(markup(music(), {}, "en")).toContain("Optional. If it is in the future, your page shows the date and counts down the days until then.");
  });

  it("turns with the page's day: midnight in Berlin, whatever the browser's zone", () => {
    vi.setSystemTime(new Date("2027-02-04T22:59:59.000Z"));
    for (const zone of ["Europe/Berlin", "America/Los_Angeles", "Pacific/Kiritimati"]) expect(inZone(zone, () => markup(music({ releaseDate: "2027-02-05" }), {})), zone).toContain(PRESAVE);
    vi.setSystemTime(new Date("2027-02-04T23:00:00.000Z"));
    for (const zone of ["Europe/Berlin", "America/Los_Angeles", "Pacific/Kiritimati"]) expect(inZone(zone, () => markup(music({ releaseDate: "2027-02-05" }), {})), zone).not.toContain(PRESAVE);
  });

  it("stacks kind and date, the date's hint linked to its field, in the console's classes", () => {
    const html = markup(music({ releaseDate: "2027-02-05" }), {});
    // Up to "Hören auf": Art and Erscheinungsdatum each take the sheet's full width.
    expect(html.slice(0, html.indexOf("<fieldset"))).toMatch(/>Art<\/label>[\s\S]*>Erscheinungsdatum<\/label>/);
    expect(html.slice(0, html.indexOf("<fieldset"))).not.toContain("grid-cols-2");
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    const date = /<input[^>]*type="date"[^>]*>/.exec(html)?.[0] ?? "";
    const described = /aria-describedby="([^"]+)"/.exec(date)?.[1] ?? "";
    expect(described).not.toBe("");
    expect(html).toMatch(new RegExp(`id="${described.split(" ")[0] ?? ""}"[^>]*>[^<]*(?:<[^>]+>)*Bis zum Erscheinen zeigt`));
    expect(html).not.toMatch(/\b(?:teal|gray|tint|white|ink)-/);
    expect(html).not.toMatch(/shadow|underline/);
  });
});
