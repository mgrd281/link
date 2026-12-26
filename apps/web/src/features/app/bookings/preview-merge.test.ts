import { describe, expect, it } from "vitest";

import { previewHours, previewOffer } from "./preview-merge";
import { defaultSettings } from "./read";
import type { BookingsState, CalendarData, GateReason, Offer, PaidReason, PriceMode } from "./types";

const state = (over: { enabled?: boolean; reasons?: GateReason[]; pageAction?: boolean; paid?: PaidReason } = {}): BookingsState => ({
  settings: { ...defaultSettings(), enabled: over.enabled ?? true, pageAction: over.pageAction ?? true, timeZone: "Europe/Berlin" },
  open: (over.reasons ?? []).length === 0,
  reasons: over.reasons ?? [],
  paid: { open: over.paid === undefined, reason: over.paid ?? null },
  dpa: { accepted: "2026-12", newest: "2026-12", ok: true, graceUntil: null },
  notifyEmail: { address: null, verified: false, codePending: false },
  counts: { requested: 0, upcoming: 0, flagged: 0, holds: 0 },
  next: [],
});

const service = (id: string, active: boolean, options: number): Offer["services"][number] => ({
  id,
  title: `Service ${id}`,
  description: "",
  currency: "EUR",
  bufferBefore: 0,
  bufferAfter: 0,
  minNoticeMinutes: null,
  maxDaysAhead: null,
  approval: null,
  active,
  withdrawal: "standard",
  options: Array.from({ length: options }, (_, index) => ({ id: `${id}-${String(index)}`, minutes: 30, placeId: "p1", priceMode: "fixed" as const, priceCents: 5000 })),
});

const offer: Offer = {
  places: [{ id: "p1", kind: "video", label: "Video", detail: null, travelBefore: 0, travelAfter: 0, approval: null }],
  services: [service("a", true, 1), service("b", false, 1), service("c", true, 0)],
};

describe("the previews' offer (plan B6 item 6): what booking_offer_for() would hand visitors", () => {
  it("keeps the active services that have an option, and the page action", () => {
    expect(previewOffer({ state: state(), offer })).toEqual({
      pageAction: true,
      services: [{ id: "a", title: "Service a", currency: "EUR", options: [{ id: "a-0", minutes: 30, placeId: "p1", priceMode: "fixed", priceCents: 5000 }] }],
      places: [{ id: "p1", kind: "video", label: "Video" }],
    });
    expect(previewOffer({ state: state({ pageAction: false }), offer })?.pageAction).toBe(false);
  });

  it("draws a page that is only not public yet as it will be once it is", () => {
    expect(previewOffer({ state: state({ reasons: ["not_public"] }), offer })).not.toBeNull();
  });

  it("has none while visitors could not book for any other reason, switched off or without services", () => {
    for (const reason of ["disabled", "paused", "hidden", "stopped", "legal", "dpa", "health", "services", "phone", "payment"] as const) expect(previewOffer({ state: state({ reasons: [reason] }), offer }), reason).toBeNull();
    expect(previewOffer({ state: state({ enabled: false }), offer })).toBeNull();
    expect(previewOffer({ state: state(), offer: { ...offer, services: [service("b", false, 1)] } })).toBeNull();
    expect(previewOffer({ state: null, offer })).toBeNull();
    expect(previewOffer({ state: state(), offer: null })).toBeNull();
  });
});

describe("the previews' paid services (ADR 0143)", () => {
  const priced = (...modes: PriceMode[]): Offer => ({ ...offer, services: [{ ...service("a", true, 0), options: modes.map((priceMode, index) => ({ id: `a-${String(index)}`, minutes: 30, placeId: "p1", priceMode, priceCents: priceMode === "free" ? null : 5000 })) }] });
  const drawn = (paid: PaidReason | undefined, ...modes: PriceMode[]) => previewOffer({ state: state(paid ? { paid } : {}), offer: priced(...modes) })?.services[0]?.options.map((option) => option.priceMode);

  it("wait for the phone number and the words on how to pay, while the free ones stay", () => {
    expect(drawn(undefined, "free", "fixed")).toEqual(["free", "fixed"]);
    expect(drawn("phone", "free", "fixed")).toEqual(["free"]);
    expect(drawn("payment", "fixed")).toBeUndefined();
  });

  it("never have a price that is not fixed", () => {
    expect(drawn(undefined, "from", "fixed", "on_request")).toEqual(["fixed"]);
    expect(drawn(undefined, "from")).toBeUndefined();
  });
});

describe("the previews' hours", () => {
  const calendar: CalendarData = {
    hours: [
      { weekday: 2, start: 13 * 60, end: 18 * 60 },
      { weekday: 1, start: 9 * 60, end: 12 * 60 },
      { weekday: 2, start: 9 * 60, end: 12 * 60 },
    ],
    overrides: [],
    timeOff: [],
    holidayOverrides: [],
  };

  it("group the week's ranges by weekday, in order, in the account's zone", () => {
    expect(previewHours({ state: state(), calendar })).toEqual({
      timeZone: "Europe/Berlin",
      days: [
        { weekday: 1, ranges: [[540, 720]] },
        { weekday: 2, ranges: [[540, 720], [780, 1080]] },
      ],
    });
  });

  it("are none without hours or while the page's target is hidden", () => {
    expect(previewHours({ state: state(), calendar: { ...calendar, hours: [] } })).toBeNull();
    expect(previewHours({ state: state({ reasons: ["hidden"] }), calendar })).toBeNull();
  });
});
