import { describe, expect, it } from "vitest";

import { choiceQuery, flowHref, placeQuery, readFlowOffer, readFlowQuery, resolveFlow, serviceQuery, submitWord } from "./flow";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(101);
const VISIT = id(102);

/** A small Chili-like offer: one service with two options, one service with three across two places. */
const raw = {
  displayName: "Chili",
  avatar: null,
  timeZone: "Europe/Berlin",
  rules: { minNoticeMinutes: 0, maxDaysAhead: 60, slotStepMinutes: 15, cancelUntilMinutes: 1440, rescheduleMax: 2, policy: null, paymentNote: "Bar oder Karte" },
  fields: { phone: "optional", note: true },
  pageAction: true,
  hoursAreOpening: false,
  services: [
    { id: id(1), title: "Rückenmassage", description: null, currency: "EUR", minNoticeMinutes: 0, maxDaysAhead: 60, options: [{ id: id(11), minutes: 30, placeId: STUDIO, priceMode: "fixed", priceCents: 3900, approval: "auto" }] },
    {
      id: id(2),
      title: "Klassische Massage",
      description: null,
      currency: "EUR",
      minNoticeMinutes: 0,
      maxDaysAhead: 60,
      options: [
        { id: id(21), minutes: 60, placeId: STUDIO, priceMode: "fixed", priceCents: 6900, approval: "auto" },
        { id: id(22), minutes: 90, placeId: STUDIO, priceMode: "fixed", priceCents: 8900, approval: "auto" },
        { id: id(23), minutes: 60, placeId: VISIT, priceMode: "fixed", priceCents: 9900, approval: "manual", withdrawal: "leisure", agreed: "0123456789abcdef" },
        { id: id(24), minutes: 90, placeId: VISIT, priceMode: "fixed", priceCents: 12900, approval: "manual", withdrawal: "someday", agreed: 7 },
      ],
    },
    // A service whose only option sits at a place the offer does not list: left out.
    { id: id(3), title: "Verloren", description: null, currency: "EUR", options: [{ id: id(31), minutes: 30, placeId: id(999), priceMode: "free", priceCents: null, approval: "auto" }] },
  ],
  places: [
    { id: STUDIO, kind: "studio", label: "Studio", detail: "Wexstraße 36, 20355 Hamburg", sendsLinkSelf: null, travel: false },
    { id: VISIT, kind: "visit", label: "Hausbesuch", detail: "bis 20 km um Hamburg", sendsLinkSelf: null, travel: true },
  ],
  legal: { name: "Chili", address: "Wexstraße 36, 20355 Hamburg", email: "chili@example.com", phone: "+49 40 123456" },
};

const offer = readFlowOffer(raw)!;

describe("readFlowOffer", () => {
  it("reads the offer and leaves out services without a listed place", () => {
    expect(offer.services.map((service) => service.title)).toEqual(["Rückenmassage", "Klassische Massage"]);
    expect(offer.places.map((place) => place.kind)).toEqual(["studio", "visit"]);
    expect(offer.fields).toEqual({ phone: "optional", note: true });
    expect(offer.rules.paymentNote).toBe("Bar oder Karte");
    expect(offer.services[1]?.options[2]?.approval).toBe("manual");
    expect(offer.legal).toEqual({ name: "Chili", address: "Wexstraße 36, 20355 Hamburg", email: "chili@example.com", phone: "+49 40 123456" });
    expect(readFlowOffer({ ...raw, legal: { name: "Chili" } })?.legal).toEqual({ name: "Chili", address: "", email: "", phone: "" });
  });

  it("reads each paid option's right to withdraw and its digest; a right it does not know is the law's 14 days", () => {
    const rights = offer.services.flatMap((service) => service.options.map((option) => [option.withdrawal, option.agreed]));
    expect(rights).toEqual([["standard", null], ["standard", null], ["standard", null], ["leisure", "0123456789abcdef"], ["standard", null]]);
  });

  it("reads free and fixed prices only: consumers book a price they are told, or none", () => {
    const options = [
      { id: id(41), minutes: 30, placeId: STUDIO, priceMode: "from", priceCents: 3900, approval: "auto" },
      { id: id(42), minutes: 45, placeId: STUDIO, priceMode: "on_request", priceCents: null, approval: "auto" },
      { id: id(43), minutes: 60, placeId: STUDIO, priceMode: "fixed", priceCents: null, approval: "auto" },
      { id: id(44), minutes: 90, placeId: STUDIO, priceMode: "free", priceCents: null, approval: "auto" },
    ];
    const read = (list: readonly unknown[]) => readFlowOffer({ ...raw, services: [{ id: id(4), title: "Beratung", options: list }] });
    expect(read(options)?.services[0]?.options.map((option) => option.id)).toEqual([id(44)]);
    expect(read(options.slice(0, 3))).toBeNull();
  });

  it("answers null for nothing bookable", () => {
    expect(readFlowOffer(null)).toBeNull();
    expect(readFlowOffer({ ...raw, services: [] })).toBeNull();
    expect(readFlowOffer({ ...raw, timeZone: "" })).toBeNull();
  });
});

describe("readFlowQuery", () => {
  it("keeps only well-formed choices", () => {
    const query = readFlowQuery({ service: id(2).toUpperCase(), place: "x", minutes: "90", day: "2027-02-30", start: "2027-01-05T09:00:00+01:00", view: "month", month: "2027-02", tz: "visitor" });
    expect(query).toEqual({ service: id(2), minutes: 90, start: "2027-01-05T08:00:00.000Z", view: "month", month: "2027-02", tz: "visitor" });
    expect(readFlowQuery(new URLSearchParams("day=2027-02-28&minutes=abc&start=tomorrow"))).toEqual({ day: "2027-02-28" });
  });
});

describe("resolveFlow", () => {
  it("starts at step 1 with several services, at step 2 with one", () => {
    expect(resolveFlow(offer, {}).step).toBe(0);
    const single = resolveFlow({ ...offer, services: [offer.services[0]!] }, {});
    expect(single).toMatchObject({ step: 1, oneService: true });
    expect(single.option?.id).toBe(id(11));
  });

  it("defaults to the first place and its shortest duration, and keeps a valid deep link", () => {
    expect(resolveFlow(offer, { service: id(2) }).option?.id).toBe(id(21));
    const deep = resolveFlow(offer, { service: id(2), place: VISIT, minutes: 90 });
    expect(deep.option?.id).toBe(id(24));
    expect(deep.durations).toEqual([60, 90]);
    expect(deep.places.map((place) => place.id)).toEqual([STUDIO, VISIT]);
  });

  it("falls back to the place's first duration, never to another place", () => {
    const choice = resolveFlow(offer, { service: id(2), place: VISIT, minutes: 45 });
    expect(choice.place?.id).toBe(VISIT);
    expect(choice.option?.id).toBe(id(23));
  });

  it("goes to step 3 with a start, and back to step 1 with view=services keeping the choice", () => {
    expect(resolveFlow(offer, { service: id(2), start: "2027-01-05T08:00:00.000Z" }).step).toBe(2);
    const back = resolveFlow(offer, { service: id(2), view: "services" });
    expect(back.step).toBe(0);
    expect(back.service?.id).toBe(id(2));
  });
});

describe("addresses", () => {
  it("builds the public address with the key's language", () => {
    expect(flowHref("chili", null, { service: id(1), day: "2027-01-05" })).toBe(`/chili/termin?service=${id(1)}&day=2027-01-05`);
    expect(flowHref("chili", "ar", {})).toBe("/chili/termin?lang=ar");
  });

  it("sends a one-option card straight on with its place and minutes", () => {
    expect(serviceQuery(offer.services[0]!)).toEqual({ service: id(1), place: STUDIO, minutes: 30 });
    expect(serviceQuery(offer.services[1]!)).toEqual({ service: id(2) });
  });

  it("keeps the day when the place changes, and the duration when the place offers it", () => {
    const query = { service: id(2), place: STUDIO, minutes: 90, day: "2027-01-05" };
    const choice = resolveFlow(offer, query);
    expect(placeQuery(choice, query, offer.places[1]!)).toEqual({ service: id(2), place: VISIT, minutes: 90, day: "2027-01-05" });
    expect(choiceQuery(choice, { ...query, start: "2027-01-05T08:00:00.000Z" })).toEqual(query);
  });
});

describe("submitWord (ADR 0110 §8's § 312j table)", () => {
  it("chooses by price and approval", () => {
    expect(submitWord({ priceMode: "free", approval: "auto" })).toBe("book");
    expect(submitWord({ priceMode: "free", approval: "manual" })).toBe("request");
    expect(submitWord({ priceMode: "fixed", approval: "auto" })).toBe("bookPaid");
    expect(submitWord({ priceMode: "fixed", approval: "manual" })).toBe("requestPaid");
  });
});
