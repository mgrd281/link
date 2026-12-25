import { describe, expect, it } from "vitest";

import { CHILI_BOOKING_URL, CHILI_HOURS, CHILI_OFFER, chiliAr, chiliDe, chiliEn, chiliServiceUrl, type ChiliHours, type ChiliPlace, type ChiliTreatmentId, type ChiliWeekday } from "@/features/previews/chili";
import { addDays } from "@/lib/time/zoned";

import { isExampleFlow } from "./examples";
import { isPreviewFlow, PREVIEW_FLOW_SLUGS, previewFlow, previewFlowHref } from "./previews";
import { slotEngine } from "./slots";
import { readFlowOffer } from "./visitor/flow";

const LANGS = ["de", "en", "ar"] as const;
const NOW = new Date("2026-12-21T08:00:00Z");

const flowOf = (lang: (typeof LANGS)[number]) => {
  const flow = previewFlow("chilimassage", lang, "Chili Massage", null);
  if (!flow) throw new Error("no preview flow");
  return flow;
};

/** Every price of his offer with a stated length, in cents, as [minutes, place, cents]. */
const stated = Object.values(CHILI_OFFER)
  .flatMap((offer) => offer.stated.map(([minutes, place, euros]) => `${String(minutes)}:${place}:${String(euros * 100)}`))
  .toSorted();

describe("booking previews (ADR 0110 owner decision 24: a real business, nothing invented)", () => {
  it("is Chili Massage alone, apart from the example flows", () => {
    expect(PREVIEW_FLOW_SLUGS).toEqual(["chilimassage"]);
    expect(isPreviewFlow("chilimassage")).toBe(true);
    expect(isPreviewFlow("moritz-albrecht")).toBe(false);
    expect(isPreviewFlow("constructor")).toBe(false);
    expect(isExampleFlow("chilimassage")).toBe(false);
    expect(previewFlow("moritz-albrecht", "de", "Moritz", null)).toBeNull();
    expect(previewFlowHref("chilimassage", "ar")).toBe("/ar/p/chilimassage/termin");
  });

  for (const lang of LANGS) {
    describe(lang, () => {
      const flow = flowOf(lang);
      const offer = readFlowOffer(flow.offer);

      it("books his five treatments with a stated length, 12 options, every price his listing's", () => {
        expect(offer).not.toBeNull();
        if (!offer) return;
        expect(offer.services).toHaveLength(5);
        const options = offer.services.flatMap((service) => service.options);
        expect(options).toHaveLength(12);
        const places = new Map(offer.places.map((place) => [place.id, place.kind]));
        const shown = options.map((option) => `${String(option.minutes)}:${places.get(option.placeId) ?? ""}:${String(option.priceCents)}`).toSorted();
        expect(shown).toEqual(stated);
        for (const option of options) {
          expect(option.priceMode).toBe("fixed");
          expect(option.approval).toBe("auto");
          expect(option.minutes).toBeGreaterThan(0);
        }
        for (const service of offer.services) {
          expect(service.title.trim()).not.toBe("");
          expect(service.currency).toBe("EUR");
        }
      });

      it("names each service as his page does, and keeps the lymphatic massage a wellness treatment", () => {
        if (!offer) return;
        const page = { de: chiliDe, en: chiliEn, ar: chiliAr }[lang];
        const titles = page.blocks.flatMap((block) => (block.type === "link" && block.id.startsWith("treatment-") ? [block.title] : []));
        for (const service of offer.services) expect(titles).toContain(service.title);
        const lymph = offer.services.at(-1);
        expect(lymph?.options.map((option) => [option.minutes, option.priceCents])).toEqual([[90, 10_900]]);
        // Its card says "Wellness" once, in the title, and the line under it what it is not.
        expect(lymph?.title).toMatch(lang === "de" ? /– Wellness$/u : lang === "en" ? /– wellness$/u : /للعناية والاسترخاء$/u);
        expect(lymph?.description).toMatch(lang === "de" ? /^Keine medizinische Lymphdrainage/u : lang === "en" ? /^Not medical lymphatic drainage/u : /ليس تصريفًا لمفاويًا طبيًا/u);
        expect(lymph?.description).not.toMatch(/wellness|للعناية|للاسترخاء/iu);
        // The card shows two lines of it: short enough never to be cut off.
        expect(lymph?.description?.length).toBeLessThanOrEqual(56);
      });

      it("names, for every option, the entry it is booked under on yipi, as his listing writes it (TRUTH-4)", () => {
        if (!offer) return;
        const options = offer.services.flatMap((service) => service.options);
        expect(Object.keys(flow.entries).toSorted()).toEqual(options.map((option) => option.id).toSorted());
        const lymph = offer.services.at(-1)?.options[0];
        expect(flow.entries[lymph?.id ?? ""]).toBe("90 min Limpodrenage");
        const back60 = offer.services[1]?.options.find((option) => option.minutes === 60);
        expect(flow.entries[back60?.id ?? ""]).toBe("60 min Kopie - Rücken-, Nacken- & Schultermassage");
      });

      it("hands every option over to its own entry on yipi, the address his page's price opens", () => {
        if (!offer) return;
        const page = { de: chiliDe, en: chiliEn, ar: chiliAr }[lang];
        const idByTitle = new Map(page.blocks.flatMap((block) => (block.type === "link" && block.id.startsWith("treatment-") ? [[block.title, block.id.replace("treatment-", "") as ChiliTreatmentId] as const] : [])));
        const places = new Map(offer.places.map((place) => [place.id, place.kind]));
        const want = offer.services.flatMap((service) =>
          service.options.map((option) => {
            const treatment = idByTitle.get(service.title);
            if (!treatment) throw new Error(service.title);
            return [option.id, chiliServiceUrl(treatment, places.get(option.placeId) as ChiliPlace, option.minutes)];
          }),
        );
        expect(flow.links).toEqual(Object.fromEntries(want));
        // None falls back to the list of all treatments, and no two options share an address.
        for (const url of Object.values(flow.links)) expect(url).toContain("serviceId=");
        expect(new Set(Object.values(flow.links)).size).toBe(12);
      });

      it("offers the studio at his address and home visits within his radius, nothing else", () => {
        if (!offer) return;
        expect(offer.places.map((place) => place.kind)).toEqual(["studio", "visit"]);
        expect(offer.places[0]?.detail).toBe("Wexstraße 36, 20355 Hamburg");
        expect(offer.places[1]?.detail?.replace(/\u00A0/g, " ")).toBe({ de: "bis 20 km", en: "within 20 km", ar: "في نطاق 20 كم" }[lang]);
        expect(offer.places.every((place) => !place.travel)).toBe(true);
        expect(offer.fields).toEqual({ phone: "off", note: false });
        expect(offer.rules).toEqual({ cancelUntilMinutes: 0, policy: null, paymentNote: null });
      });

      it("lists what has no stated length, so it is never offered here", () => {
        expect(flow.outside).toBe(CHILI_BOOKING_URL);
        expect(flow.unstated.map((item) => item.prices.map(({ place, cents }) => `${place}:${String(cents)}`))).toEqual([["studio:9900"], ["studio:9900", "visit:12000"], ["studio:9900"]]);
        for (const item of flow.unstated) expect(item.title.trim()).not.toBe("");
      });
    });
  }

  it("keeps the same ids in every language", () => {
    const ids = (lang: (typeof LANGS)[number]) => {
      const offer = readFlowOffer(flowOf(lang).offer);
      return [...(offer?.places.map((place) => place.id) ?? []), ...(offer?.services.flatMap((service) => [service.id, ...service.options.map((option) => option.id)]) ?? [])];
    };
    expect(ids("de")).toHaveLength(2 + 5 + 12);
    expect(new Set(ids("de")).size).toBe(19);
    for (const id of ids("de")) expect(id).toMatch(/^9[abc]000000-0000-4000-8000-\d{12}$/);
    expect(ids("en")).toEqual(ids("de"));
    expect(ids("ar")).toEqual(ids("de"));
  });

  it("reads his hours and nothing else: no bookings, no closed days, no cap", () => {
    const flow = flowOf("de");
    for (const [from, to] of [["2026-12-21", "2026-12-27"], ["2026-12-24", "2027-01-02"], ["2027-02-01", "2027-02-28"]] as const) {
      const rows = flow.rows(from, to);
      expect(rows.bookings).toEqual([]);
      expect(rows.holidays).toEqual([]);
      expect(rows.overrides).toEqual([]);
      expect(rows.timeOff).toEqual([]);
      expect(rows.dailyCap).toBeNull();
      expect(rows.holidayRegion).toBeNull();
      expect(rows.timeZone).toBe("Europe/Berlin");
      expect(rows.slotStepMinutes).toBe(30);
      const hours = Object.fromEntries(([1, 2, 3, 4, 5, 6, 7] as const).map((day) => [day, rows.hours.filter((row) => row.weekday === day).map((row) => [row.start, row.end])])) as Record<ChiliWeekday, number[][]>;
      expect(hours).toEqual(Object.fromEntries(Object.entries(CHILI_HOURS).map(([day, ranges]) => [day, ranges.map((range) => [...range])])) as unknown as ChiliHours);
      for (const option of rows.options) expect([option.minNoticeMinutes, option.maxDaysAhead, option.before, option.after]).toEqual([120, 60, 0, 0]);
    }
  });

  it("opens over Christmas as his hours say, a 90-minute treatment ending by closing time", () => {
    const flow = flowOf("de");
    const offer = readFlowOffer(flow.offer);
    const classic90 = offer?.services[0]?.options.find((option) => option.minutes === 90);
    if (!classic90) throw new Error("no 90-minute option");
    const from = "2026-12-21";
    const to = addDays(from, 6);
    const days = slotEngine(flow.rows(from, to), { fromDay: from, toDay: to }).days(classic90.id, NOW);
    expect(days.every((day) => day.state !== "full")).toBe(true);
    // Thursday 24 Dec, open 9–13 and 14–20: 90 minutes start from 9:00 to 11:30 and from 14:00 to 18:30.
    const thursday = days.find((day) => day.day === "2026-12-24");
    expect(thursday?.state).toBe("open");
    expect(thursday?.slots.map((slot) => slot.label)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30"]);
    // Sunday 27 Dec: no hours on yipi, so no time.
    expect(days.find((day) => day.day === "2026-12-27")?.slots).toEqual([]);
  });
});
