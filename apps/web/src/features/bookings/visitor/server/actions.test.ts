import { afterEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";

/**
 * The flow's one server action (plan B4 item 1a) answers nothing while bookings are off: its id is in the build either
 * way, so a crafted POST must find no step, no echo of what it sent and no read of the creator's page. With bookings on,
 * the language switch of step 3 answers the same step with every field kept, without a booking and without a read.
 */
const state = vi.hoisted(() => ({ bookings: false }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return state.bookings;
  },
}));
vi.mock("@/lib/supabase/config", async (importOriginal) => ({ ...(await importOriginal<object>()), supabaseEnabled: true }));
const load = vi.fn(() => Promise.resolve(null));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: load }));
const create = vi.fn();
vi.mock("@/features/bookings/server/create", () => ({ createBooking: create }));

const { flowAction } = await import("./actions");

const KEY = "2f1d9c1e-6a8b-4c55-9d3e-0c7b2a4e5f61";

const formOf = (entries: Record<string, string>): FormData => {
  const form = new FormData();
  for (const [name, value] of Object.entries(entries)) form.set(name, value);
  return form;
};

const typed = { name: "Lea Kraus", email: "lea@example.org", phone: "+49 170 1234567", address: "Hauptstr. 1", note: "Bitte klingeln" };

describe("the flow's server action", () => {
  afterEach(() => {
    state.bookings = false;
    load.mockClear();
    create.mockClear();
  });

  it("answers nothing while bookings are off, for every form, and reads nothing", async () => {
    const forms = [
      { form: "details", intent: "lang:en", idempotencyKey: KEY, ...typed },
      { form: "details", idempotencyKey: KEY, optionId: KEY, startsAt: "2027-01-04T09:00:00Z", ...typed },
      { form: "code", token: "t", code: "123456" },
      { form: "success", token: "t", key: KEY },
      {},
    ];
    for (const entries of forms) {
      await expect(flowAction("mila", "de", null, formOf(entries))).resolves.toBeNull();
    }
    expect(load).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps every field and the key on step 3's language switch while bookings are on, without a booking", async () => {
    state.bookings = true;
    const answer = await flowAction("mila", "de", null, formOf({ form: "details", intent: "lang:en", idempotencyKey: KEY, ...typed }));
    expect(answer).toEqual({ kind: "details", fields: typed, key: KEY, errors: [], notice: null });
    expect(load).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
