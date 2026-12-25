import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreateInput } from "@/features/bookings/server/create";
import type * as Guard from "@/features/bookings/server/guard";
import { refusal, type Refusal } from "@/features/bookings/server/respond";
import { bookingSecrets, formStart } from "@/features/bookings/server/tokens";

/**
 * Step 3 of an appointment with a price without JavaScript: the form's own action sends what the page showed (the offer's
 * digest) and that the box is ticked, and draws the step again when the offer changed, everything typed kept, the box empty.
 */
const OPTION = "00000000-0000-4000-8000-000000000011";
const SERVICE = "00000000-0000-4000-8000-000000000001";
const PLACE = "00000000-0000-4000-8000-000000000101";
const KEY = "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77";
const AGREED = "0123456789abcdef";

const offerOf = (withdrawal: string, agreed: string) => ({
  displayName: "Studio",
  timeZone: "Europe/Berlin",
  rules: { cancelUntilMinutes: 0, policy: null, paymentNote: "Bar" },
  fields: { phone: "off", note: true },
  services: [{ id: SERVICE, title: "Beratung", currency: "EUR", options: [{ id: OPTION, minutes: 60, placeId: PLACE, priceMode: "fixed", priceCents: 9000, approval: "auto", withdrawal, agreed }] }],
  places: [{ id: PLACE, kind: "studio", label: "Studio", detail: "Musterstraße 1", sendsLinkSelf: null, travel: false }],
  legal: { name: "Mara Seebach", address: "Musterstraße 1", email: "mara@example.com", phone: "+49 30 1234567" },
});

const state = vi.hoisted((): { offer: unknown; sent: unknown[]; outcome: unknown } => ({ offer: null, sent: [], outcome: null }));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: () => Promise.resolve({ booking: { offer: state.offer, hours: null } }) }));
vi.mock("@/features/bookings/server/guard", async (importOriginal) => ({
  ...(await importOriginal<typeof Guard>()),
  bookingRoutesOn: () => true,
  actionPost: () => Promise.resolve({ client: {}, secrets: {}, place: { ip: "203.0.113.7" }, now: new Date("2027-03-01T07:00:00Z"), body: {} }),
}));
vi.mock("@/features/bookings/server/create", () => ({
  createBooking: (input: CreateInput) => {
    state.sent.push(input.body);
    return Promise.resolve(state.outcome);
  },
}));

const { flowAction } = await import("./actions");

const TYPED = { name: "Vera", email: "vera@example.org", phone: "", address: "", note: "Bis bald" };
const post = (over: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ form: "details", optionId: OPTION, serviceId: SERVICE, startsAt: "2027-03-02T09:00:00.000Z", idempotencyKey: KEY, agreed: AGREED, ...TYPED, ...over })) form.set(name, value);
  return flowAction("studio", null, null, form);
};
const refuses = (outcome: Refusal) => {
  state.outcome = outcome;
};

afterEach(() => {
  state.sent.length = 0;
  vi.unstubAllEnvs();
});

describe("step 3's form without JavaScript, with a price", () => {
  it("sends the digest and the ticked box, and never the words beside it", async () => {
    state.offer = offerOf("standard", AGREED);
    refuses(refusal(409, "changed"));
    await post({ early: "1", early_text: "my own words" });
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0]).toMatchObject({ agreed: AGREED, early: true, idempotencyKey: KEY });
    expect(JSON.stringify(state.sent[0])).not.toContain("my own words");
  });

  it("draws the step again when the offer changed: a notice, every typed field and the same key, no tick", async () => {
    state.offer = offerOf("standard", AGREED);
    refuses(refusal(409, "changed"));
    const outcome = await post({ early: "1" });
    expect(outcome).toEqual({ kind: "details", fields: TYPED, key: KEY, errors: [], notice: "changed" });
  });

  it("answers the island's own request for the changed page without asking the database", async () => {
    expect(await post({ early: "1", intent: "changed" })).toEqual({ kind: "details", fields: TYPED, key: KEY, errors: [], notice: "changed" });
    expect(await post({ early: "1", intent: "lang:en" })).toEqual({ kind: "details", fields: TYPED, key: KEY, errors: [], notice: null });
    expect(state.sent).toEqual([]);
  });

  it("goes on with the start of the form that was sent, so one more tick asks for no code; not with a hurried, foreign or old one", async () => {
    vi.stubEnv("BOOKING_TOKEN_SECRET", "a-booking-secret-for-this-test-of-32-bytes-or-more");
    const secrets = bookingSecrets();
    if (!secrets) throw new Error("the test's secret is too short");
    const ago = (seconds: number, username = "studio") => formStart(secrets, username, new Date(Date.now() - seconds * 1000));
    const started = ago(60);
    expect(await post({ early: "1", intent: "changed", formStart: started })).toMatchObject({ notice: "changed", started });
    expect(await post({ intent: "lang:en", formStart: started })).toMatchObject({ started });
    for (const other of [ago(1), ago(60, "somebody"), ago(25 * 3600), "made.up", ""]) expect(await post({ intent: "changed", formStart: other })).not.toHaveProperty("started");
  });

  it("asks for the box beside the other problems, and books nothing without it", async () => {
    state.offer = offerOf("standard", AGREED);
    expect(await post({ name: " " })).toMatchObject({ kind: "details", errors: ["name", "early"], notice: null });
    expect(state.sent).toEqual([]);
    // The database's own answer names the same field.
    refuses(refusal(400, "invalid", { field: "early" }));
    expect(await post({ early: "1" })).toMatchObject({ kind: "details", errors: ["early"] });
  });

  it("asks for no box where there is no right, nor for one the page never showed", async () => {
    refuses(refusal(409, "changed"));
    state.offer = offerOf("leisure", AGREED);
    expect(await post()).toMatchObject({ errors: [], notice: "changed" });
    expect(state.sent.at(-1)).not.toHaveProperty("early");
    // The page showed a service without a right to withdraw; since then it has one.
    state.offer = offerOf("standard", "fedcba9876543210");
    expect(await post()).toMatchObject({ errors: [], notice: "changed" });
  });
});
