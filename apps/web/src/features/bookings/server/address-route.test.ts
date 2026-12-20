import { afterEach, describe, expect, it, vi } from "vitest";

import type { PublicPage } from "@/features/creator/public-page";
import type * as Flags from "@/lib/flags";

/**
 * `/b/<key>` and `/b/<key>/termine` read the page once and answer as ADR 0110 §1 says, the flag and the offer as this
 * build and the database give them. The page loader is a stand-in here; the routes themselves run in the e2e suite.
 */
const state = vi.hoisted(() => ({ bookings: false, page: null as PublicPage | null }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return state.bookings;
  },
}));
const load = vi.fn((username: string) => Promise.resolve(username === "mila" ? state.page : null));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: (username: string) => load(username) }));

const { bookingRoute } = await import("./address-route");

const page = ({ renamed = false, offer = false }: { renamed?: boolean; offer?: boolean }): PublicPage => ({
  page: {
    profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
    blocks: renamed ? [{ id: "p", type: "project", title: "Beratung", slug: "termin-2", was: ["termin", "termine"], visible: true, highlight: false } as never] : [],
  },
  theme: {},
  legal: { name: "", address: "", email: "", phone: "" },
  updatedAt: "",
  ...(state.bookings ? { booking: { offer: offer ? { services: [] } : null, hours: null } } : {}),
});

describe("the booking flow's root", () => {
  afterEach(() => {
    state.bookings = false;
    state.page = null;
    load.mockClear();
  });

  it("is the 404 for a key the proxy never writes, an unknown name or a page that is not public", async () => {
    state.page = page({});
    await expect(bookingRoute("mila~~en-de", "termin")).resolves.toEqual({ kind: "missing" });
    await expect(bookingRoute("Mila", "termin")).resolves.toEqual({ kind: "missing" });
    await expect(bookingRoute("nobody", "termin")).resolves.toEqual({ kind: "missing" });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("flag off: a project renamed from termin answers 308 to it, none answers the 404, for termin and termine alike", async () => {
    state.page = page({ renamed: true });
    await expect(bookingRoute("mila", "termin")).resolves.toEqual({ kind: "moved", username: "mila", slug: "termin-2" });
    await expect(bookingRoute("mila~en", "termine")).resolves.toEqual({ kind: "moved", username: "mila", slug: "termin-2" });
    state.page = page({});
    await expect(bookingRoute("mila", "termin")).resolves.toEqual({ kind: "missing" });
    await expect(bookingRoute("mila", "termine")).resolves.toEqual({ kind: "missing" });
  });

  it("flag on, no offer and a renamed project: 308; with an offer: the flow; termine never opens the flow", async () => {
    state.bookings = true;
    state.page = page({ renamed: true });
    await expect(bookingRoute("mila", "termin")).resolves.toEqual({ kind: "moved", username: "mila", slug: "termin-2" });
    state.page = page({ renamed: true, offer: true });
    await expect(bookingRoute("mila~ar", "termin")).resolves.toMatchObject({ kind: "flow", username: "mila", language: "ar" });
    await expect(bookingRoute("mila", "termine")).resolves.toEqual({ kind: "moved", username: "mila", slug: "termin-2" });
    state.page = page({ offer: true });
    await expect(bookingRoute("mila", "termin")).resolves.toMatchObject({ kind: "flow", username: "mila", language: null });
    await expect(bookingRoute("mila", "termine")).resolves.toEqual({ kind: "missing" });
    // No offer and nothing renamed: the flow, which says bookings are not possible right now.
    state.page = page({});
    await expect(bookingRoute("mila", "termin")).resolves.toMatchObject({ kind: "flow" });
  });
});
