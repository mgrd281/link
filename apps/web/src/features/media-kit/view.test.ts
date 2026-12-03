import { pageSchema, type MediaKit, type Page } from "@linkyo/blocks";
import { kitEmail } from "@linkyo/blocks/media-kit";
import type { HeadingStyle } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { sampleKitPage } from "./sample";
import { audienceView, gridColumns, KIT_FILL, KIT_SECTIONS, kitView, offerView, REACH_SIDE_BY_SIDE, sectionHead, type KitView } from "./view";

const NOW = new Date("2026-11-30T12:00:00Z");
const LOCALES = ["en", "de", "ar"] as const;

const elijah = (locale: (typeof LOCALES)[number] = "en"): Page => {
  const page = previewPage("elijahbuchan", locale)?.page;
  if (!page) throw new Error(`Elijah's ${locale} page is missing`);
  return page;
};
const view = (page: Page, mode: KitView["mode"], extra: { updatedAt?: string } = {}): KitView => kitView(page, { mode, base: "/en/p/elijahbuchan", now: NOW, ...extra });
const withKit = (page: Page, kit: MediaKit | undefined): Page => ({ ...page, profile: { ...page.profile, mediaKit: kit } });
const keys = (kit: KitView) => kit.sections.map((section) => section.key);
const numbers = (kit: KitView) => kit.sections.map((section) => section.number);

describe("sections", () => {
  it("stand in one order and are numbered over those shown, without gaps", () => {
    const sample = view(sampleKitPage("en"), "public");
    expect(keys(sample)).toEqual(["reach", "audience", "collaborations", "work", "testimonials", "services"]);
    expect(numbers(sample)).toEqual(["01", "02", "03", "04", "05", "06"]);
    expect(sample.sections.map((section) => section.title)).toEqual(["sections.reach", "sections.audience", "sections.collabs", "sections.work", "sections.quotes", "sections.offer"]);

    // Elijah's kit has no audience: collaborations are 02, not 03.
    for (const mode of ["public", "preview"] as const) {
      const kit = view(elijah(), mode);
      expect(keys(kit), mode).toEqual(["reach", "collaborations", "work"]);
      expect(numbers(kit), mode).toEqual(["01", "02", "03"]);
      expect(kit.sections.every((section) => section.placeholder === null), mode).toBe(true);
    }
  });

  it("show the owner every part but the testimonials, a placeholder where one is empty", () => {
    const kit = view(elijah(), "owner");
    expect(kit.sections.map(({ key, number, placeholder }) => [key, number, placeholder])).toEqual([
      ["reach", "01", null],
      ["audience", "02", "fill.audience"],
      ["collaborations", "03", null],
      ["work", "04", null],
      ["services", "05", "fill.offer"],
    ]);
    const empty = view(withKit(elijah(), { on: true }), "owner");
    expect(empty.sections.map(({ key, placeholder }) => [key, placeholder])).toEqual([
      ["reach", "sections.reach"],
      ["audience", "fill.audience"],
      ["collaborations", "sections.collabs"],
      ["work", "sections.work"],
      ["services", "fill.offer"],
    ]);
    expect(view(withKit(elijah(), { on: true }), "public").sections).toEqual([]);
  });

  it("have addresses for every part and the contact panel, and words in all three languages", () => {
    expect(KIT_SECTIONS.map((section) => section.key)).toEqual(["reach", "audience", "collaborations", "work", "testimonials", "services"]);
    const words = [...KIT_SECTIONS.map((section) => section.title), ...Object.values(KIT_FILL), "audience.source", "audience.sourceDate", "offer.allOnRequest", "offer.vat.plus", "offer.vat.incl", "offer.vat.none", "offer.guide", "disclaimer", "disclaimerPrepared", "disclaimerPreparedUndated", "fill.invite.number", "fill.invite.title", "fill.owner", "fill.number"];
    for (const [locale, messages] of Object.entries({ en, de, ar })) {
      for (const word of words) {
        const value = word.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], messages.mediaKit);
        expect(typeof value, `${word} in ${locale}`).toBe("string");
      }
    }
  });
});

describe("section heads", () => {
  it("follow the template's heading style", () => {
    const heads = (["numbered", "marker", "headline", "mono", "rule", "sans", "sans-upper", "display", "signpost"] as const satisfies readonly HeadingStyle[]).map((style) => [style, sectionHead(style)]);
    expect(Object.fromEntries(heads)).toEqual({
      numbered: { number: "accent", line: "top" },
      marker: { number: "accent", line: "top" },
      headline: { number: "headline", line: "top" },
      mono: { number: "mono", line: "top" },
      rule: { number: "muted", line: "trailing" },
      sans: { number: "muted", line: "top" },
      "sans-upper": { number: "muted", line: "top" },
      display: { number: "muted", line: "top" },
      signpost: { number: "muted", line: "top" },
    });
  });
});

describe("gridColumns", () => {
  it("lays reach out by count: never more than three from layout.prose, four where the count divides by four", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((count) => gridColumns(count, "reach"))).toEqual([
      "grid-cols-1",
      "grid-cols-2",
      "grid-cols-2 @prose:grid-cols-3 print:grid-cols-3",
      "grid-cols-2 @work:grid-cols-4 print:grid-cols-4",
      "grid-cols-2 @prose:grid-cols-3 print:grid-cols-3",
      "grid-cols-2 @prose:grid-cols-3 print:grid-cols-3",
      "grid-cols-2 @work:grid-cols-4 print:grid-cols-4",
      "grid-cols-2 @work:grid-cols-4 print:grid-cols-4",
    ]);
  });

  it("lays work out two, three, four across, and four in two rows of two from layout.prose", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((count) => gridColumns(count, "work"))).toEqual([
      ...[1, 2, 3].map(() => "grid-cols-2 @prose:grid-cols-3 @work:grid-cols-4 print:grid-cols-4"),
      "grid-cols-2 @work:grid-cols-4 print:grid-cols-4",
      ...[5, 6, 7, 8].map(() => "grid-cols-2 @prose:grid-cols-3 @work:grid-cols-4 print:grid-cols-4"),
    ]);
  });
});

describe("reach", () => {
  it("puts Elijah's two groups side by side, his own first under his name", () => {
    for (const locale of LOCALES) {
      const reach = view(elijah(locale), "preview").reach;
      expect(reach?.groups.map((group) => [group.title, group.items.map((item) => item.id), group.columns]), locale).toEqual([
        ["Elijah Buchan", ["tiktok", "instagram"], "grid-cols-2"],
        ["BUCHAN", ["brand-instagram", "brand-tiktok"], "grid-cols-2"],
      ]);
      expect(reach?.sideBySide, locale).toBe(true);
      expect(reach?.asOf, locale).toBe("2026-11-29");
    }
    expect(REACH_SIDE_BY_SIDE).toBe("@work:grid-cols-2 @work:gap-x-6 print:grid-cols-2 print:gap-x-6");
  });

  it("shows an account without its number to the owner only, and then the groups stack", () => {
    const owner = view(elijah(), "owner").reach;
    expect(owner?.groups[0]?.items.map((item) => [item.id, item.value])).toEqual([
      ["tiktok", 83_117],
      ["instagram", 68_000],
      ["youtube", undefined],
    ]);
    expect(owner?.groups[0]?.columns).toBe("grid-cols-2 @prose:grid-cols-3 print:grid-cols-3");
    expect(owner?.sideBySide).toBe(false);
    for (const mode of ["public", "preview"] as const) {
      const shown = view(elijah(), mode).reach?.groups.flatMap((group) => group.items.map((item) => item.id));
      expect(shown, mode).not.toContain("youtube");
    }
  });

  it("stacks more than two groups, a group of three, and draws no title without groups", () => {
    const account = (id: string, group?: string) => ({ id, platform: "instagram" as const, handle: `@${id}`, metric: "followers" as const, value: 1000, ...(group ? { group } : {}) });
    const side = (reach: ReturnType<typeof account>[]) => view(withKit(elijah(), { on: true, reach }), "public").reach;
    expect(side([account("a"), account("b", "X"), account("c", "Y")])?.sideBySide).toBe(false);
    expect(side([account("a"), account("b"), account("c"), account("d", "X")])?.sideBySide).toBe(false);
    expect(side([account("a"), account("b", "X")])?.sideBySide).toBe(true);
    const single = side([account("a"), account("b")]);
    expect(single?.groups.map((group) => group.title)).toEqual([null]);
    expect(single?.sideBySide).toBe(false);
    expect(view(sampleKitPage("en"), "public").reach?.sideBySide).toBe(false);
  });
});

describe("the still-to-add panel and placeholders", () => {
  it("names in preview mode what the person adds once they take over, in the kit's order", () => {
    expect(view(elijah(), "preview").invite).toEqual([
      { kind: "number", platform: "youtube", metric: "subscribers" },
      { kind: "part", words: "fill.audience" },
      { kind: "part", words: "fill.offer" },
    ]);
    expect(view(withKit(elijah(), { on: true }), "preview").invite).toEqual([
      { kind: "part", words: "sections.reach" },
      { kind: "part", words: "fill.audience" },
      { kind: "part", words: "sections.collabs" },
      { kind: "part", words: "sections.work" },
      { kind: "part", words: "fill.offer" },
    ]);
    expect(view(sampleKitPage("en"), "preview").invite).toEqual([]);
  });

  it("is never there in public or owner mode, and placeholders never outside owner mode", () => {
    for (const mode of ["public", "owner"] as const) expect(view(elijah(), mode).invite, mode).toEqual([]);
    for (const mode of ["public", "preview"] as const) {
      expect(view(withKit(elijah(), { on: true }), mode).sections.some((section) => section.placeholder !== null), mode).toBe(false);
    }
  });
});

describe("the disclaimer", () => {
  it("speaks for the creator, or for Linkyo on a prepared page, with the reach's date", () => {
    expect(view(elijah(), "public").disclaimer).toEqual({ words: "disclaimer" });
    expect(view(elijah(), "owner").disclaimer).toEqual({ words: "disclaimer" });
    expect(view(elijah(), "preview").disclaimer).toEqual({ words: "disclaimerPrepared", date: "2026-11-29" });
    expect(view(withKit(elijah(), { on: true }), "preview").disclaimer).toEqual({ words: "disclaimerPreparedUndated" });
  });
});

describe("contact", () => {
  it("writes to Elijah's address from his link block", () => {
    const { contact } = view(elijah(), "preview");
    expect(contact).toMatchObject({ email: "info@buchan-official.com", emailPlaceholder: false, via: null, reply: null });
  });

  it("keeps the panel without an address: no enquiry and no e-mail row, a placeholder line for the owner", () => {
    const page = sampleKitPage("en");
    const noMail: Page = { ...page, blocks: page.blocks.map((block) => (block.type === "contact" ? { ...block, links: [] } : block)) };
    expect(kitEmail(noMail, NOW)).toBeNull();
    for (const mode of ["public", "preview"] as const) {
      const { contact } = view(noMail, mode);
      expect(contact.email, mode).toBeNull();
      expect(contact.emailPlaceholder, mode).toBe(false);
      // The panel keeps its other ways in.
      expect(contact.action?.url, mode).toBe("https://milaaurel.com/booking");
      expect(contact.via, mode).toBe("Kollektiv Booking");
    }
    expect(view(noMail, "owner").contact.emailPlaceholder).toBe(true);
  });

  it("offers the contact block's own way in only when it is not an e-mail", () => {
    expect(view(sampleKitPage("de"), "public").contact).toEqual({
      email: "booking@milaaurel.com",
      emailPlaceholder: false,
      action: { label: "Termin buchen", url: "https://milaaurel.com/booking", icon: "calendar" },
      via: "Kollektiv Booking",
      reply: "Antwort innerhalb von 2 Arbeitstagen",
    });
    expect(view(elijah(), "public").contact.action).toBeNull();
  });
});

describe("cover", () => {
  it("repeats the page's own headline numbers unless they are switched off", () => {
    expect(view(elijah(), "public").cover.headline).toEqual(elijah().profile.stats?.map(({ value, label }) => ({ value, label })));
    expect(view(elijah(), "public").cover.headline.map((stat) => stat.value)).toEqual(["161.9K", "2.5M", "780K"]);
    const off = elijah();
    expect(view(withKit(off, { ...off.profile.mediaKit, headline: false }), "public").cover.headline).toEqual([]);
  });

  it("dates the kicker by the reach, else by the page's last change", () => {
    expect(view(elijah(), "public").cover.asOf).toBe("2026-11-29");
    expect(view(withKit(elijah(), { on: true }), "public", { updatedAt: "2026-11-30T09:00:00Z" }).cover.asOf).toBe("2026-11-30T09:00:00Z");
    expect(view(withKit(elijah(), { on: true }), "public").cover.asOf).toBeNull();
  });

  it("introduces with the kit's own words, else the bio, and lists the facts", () => {
    const page = elijah();
    expect(view(page, "public").cover.intro).toBe(page.profile.bio);
    expect(view(withKit(page, { on: true, intro: "  " }), "public").cover.intro).toBe(page.profile.bio);
    const sample = view(sampleKitPage("en"), "public").cover;
    expect(sample.intro).toMatch(/^Mila Aurel plays/);
    expect(sample.facts).toEqual({ location: "Berlin", topics: ["Electronic music", "DJ sets", "Music production", "Synthesizers", "Nightlife"], languages: ["de", "en", "fr", "es"] });
    expect(sample.status).toBe("Booking for spring 2027");
    expect(view(sampleKitPage("en"), "public").cover.status).not.toBeNull();
    expect(kitView(sampleKitPage("en"), { mode: "public", base: "", now: new Date("2027-04-01T12:00:00Z") }).cover.status).toBeNull();
  });
});

describe("services", () => {
  const offers = (list: { from?: number }[]): NonNullable<MediaKit["offers"]> => list.map((offer, index) => ({ id: `o${String(index)}`, title: `Offer ${String(index)}`, ...offer }));

  it("say 'from' or 'on request' per service, with one VAT and guide-price caption, when a price is shown", () => {
    const priced = offerView({ offers: offers([{ from: 1200 }, {}]) });
    expect(priced?.items.map((item) => item.rate)).toEqual([{ kind: "from", amount: 1200 }, { kind: "onRequest" }]);
    expect(priced?.caption).toEqual({ vat: "offer.vat.plus" });
    expect(priced?.meta).toBeNull();
    expect(priced?.currency).toBe("EUR");
    expect(offerView({ offers: offers([{ from: 0 }]), vat: "incl", currency: "CHF" })).toMatchObject({ caption: { vat: "offer.vat.incl" }, currency: "CHF" });
    expect(offerView({ offers: offers([{ from: 500 }]), vat: "none" })?.caption).toEqual({ vat: "offer.vat.none" });
  });

  it("show no price line and no caption when none has a price: the meta line says so once", () => {
    const none = offerView({ offers: offers([{}, {}]), vat: "incl" });
    expect(none?.items.map((item) => item.rate)).toEqual([null, null]);
    expect(none?.caption).toBeNull();
    expect(none?.meta).toBe("offer.allOnRequest");
    expect(offerView({ offers: [] })).toBeNull();
    expect(offerView(undefined)).toBeNull();
  });

  it("read the sample's six services, four of them priced", () => {
    const offer = view(sampleKitPage("ar"), "public").offer;
    expect(offer?.items.map((item) => item.rate?.kind)).toEqual(["from", "from", "from", "from", "onRequest", "onRequest"]);
    expect(offer?.currency).toBe("USD");
  });
});

describe("audience", () => {
  it("sorts countries by share and ages by age, and adds 'other' to women and men", () => {
    const audience = view(sampleKitPage("en"), "public").audience;
    expect(audience?.countries.map((country) => country.code)).toEqual(["DE", "AT", "CH", "NL", "US"]);
    expect(audience?.ages.map((age) => age.band)).toEqual(["13-17", "18-24", "25-34", "35-44", "45-54", "55+"]);
    expect(audience?.gender).toEqual([
      { key: "women", share: 54.2 },
      { key: "men", share: 43.1 },
      { key: "other", share: 2.7 },
    ]);
    expect(audience?.engagement).toBe(4.8);
    expect(audience?.meta).toEqual({ words: "audience.source", platform: "instagram", date: "2026-11-18" });
  });

  it("adds 'other' only from 0.5, and only when both women and men are given", () => {
    expect(audienceView({ women: 61.2, men: 37.9 })?.gender.at(-1)).toEqual({ key: "other", share: 0.9 });
    expect(audienceView({ women: 60, men: 39.6 })?.gender.map((row) => row.key)).toEqual(["women", "men"]);
    expect(audienceView({ women: 50, men: 50 })?.gender.map((row) => row.key)).toEqual(["women", "men"]);
    expect(audienceView({ women: 60.3, men: 40.2 })?.gender.map((row) => row.key)).toEqual(["women", "men"]);
    expect(audienceView({ women: 64 })?.gender).toEqual([{ key: "women", share: 64 }]);
  });

  it("names its source when it has a date, and is absent without a fact", () => {
    expect(audienceView({ engagement: 3.1, asOf: "2026-11-01" })?.meta).toEqual({ words: "audience.sourceDate", date: "2026-11-01" });
    expect(audienceView({ engagement: 3.1, platform: "tiktok" })?.meta).toBeNull();
    expect(audienceView({ platform: "tiktok", asOf: "2026-11-01" })).toBeNull();
    expect(audienceView(undefined)).toBeNull();
    expect(view(elijah(), "public").audience).toBeNull();
  });
});

describe("the sample kit", () => {
  for (const locale of LOCALES) {
    it(`parses and keeps every entry at the limits (${locale})`, () => {
      const page = sampleKitPage(locale);
      const parsed = pageSchema.safeParse(page);
      expect(parsed.success, JSON.stringify(parsed.error?.issues.slice(0, 3))).toBe(true);
      const kit = parsed.data?.profile.mediaKit;
      expect(kit?.on).toBe(true);
      expect(kit?.reach).toHaveLength(8);
      expect(kit?.collabs).toHaveLength(12);
      expect(kit?.work).toHaveLength(8);
      expect(kit?.offers).toHaveLength(6);
      expect(kit?.topics).toHaveLength(5);
      expect(kit?.languages).toHaveLength(4);
      expect(kit?.audience?.countries).toHaveLength(5);
      expect(kit?.audience?.ages).toHaveLength(6);
      expect(kit?.audience?.women).toBe(54.2);
      // Nothing dropped on the way: what the page holds is what was written.
      expect(parsed.data?.profile.mediaKit).toEqual(page.profile.mediaKit);

      const shown = view(page, "public");
      expect(shown.work.map((tile) => tile.blockId)).toEqual(["live-set", "clips", "clips", "clips", "clips", "poster-card", "vinyl-card", "nachtstrom-tour"]);
      expect(shown.work.at(-1)?.href).toBe("/en/p/elijahbuchan/nachtstrom-tour");
      expect(shown.quotes?.items).toHaveLength(3);
      expect(shown.reach?.groups.map((group) => group.items.length)).toEqual([6, 2]);
      expect(shown.collabs.filter((collab) => collab.url !== undefined)).toHaveLength(4);
    });
  }
});
