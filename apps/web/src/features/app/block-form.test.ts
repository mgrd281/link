import type { Block, BlockOf } from "@linkyo/blocks";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { TooltipProvider } from "@linkyo/ui";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));
// The form reads the page it is edited on and the kind of page; neither matters to the words below.
vi.mock("./site-context", () => ({ useSite: () => ({ doc: { blocks: [] }, site: {} }) }));

import { BlockForm } from "./block-form";
import type { FieldErrors } from "./validate";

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
