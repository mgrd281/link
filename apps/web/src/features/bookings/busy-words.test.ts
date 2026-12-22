import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { AvailabilityRows } from "@/features/bookings/slots";
import type * as Flags from "@/lib/flags";
import { addDays, wallToInstant } from "@/lib/time/zoned";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/**
 * A time that a connected calendar takes is told like a time another visitor took (ADR 0110 §5): the same screens and
 * the same words, everywhere a visitor meets it, so nobody outside learns that the creator has something in a calendar
 * of their own. Step 2 on a chosen time that is gone, step 3's own POST without JavaScript, the island's answers and
 * the manage page's move.
 */
const MESSAGES = { de, en, ar } as const;
const LANGS = ["de", "en", "ar"] as const;
type Lang = (typeof LANGS)[number];

interface Answer {
  data: unknown;
  error: unknown;
}
const db = vi.hoisted(() => ({ rpcs: new Map<string, () => Answer>() }));
const created = vi.hoisted(() => ({ error: "taken" }));
const page = vi.hoisted((): { value: unknown } => ({ value: null }));

vi.mock("@/lib/supabase/config", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  supabaseEnabled: true,
}));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  bookingsEnabled: true,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: Lang; namespace: string }) =>
    Promise.resolve(
      createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "booking" }),
    ),
}));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("next/navigation", () => ({
  redirect: (address: string) => {
    throw new Error(`redirect ${address}`);
  },
}));
vi.mock("@/features/creator/public-page", () => ({ loadPublicPage: () => Promise.resolve(page.value) }));
vi.mock("@/features/bookings/server/create", async (importOriginal) => {
  const { refusal } = await import("./server/respond");
  return {
    ...(await importOriginal<object>()),
    createBooking: () => Promise.resolve(refusal(409, created.error as "taken", { nearest: [] })),
  };
});
// The checks before the work (the page's own origin, the brakes, the blocked list) have their own tests (guard).
vi.mock("@/features/bookings/server/guard", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  actionPost: () =>
    Promise.resolve({
      client: {
        rpc: (name: string) => Promise.resolve(db.rpcs.get(name)?.() ?? { data: null, error: null }),
      },
      secrets: { current: "a-test-secret-of-forty-bytes-and-more-01", previous: null },
      now: new Date(),
      place: { ip: "203.0.113.7" },
      body: {},
    }),
}));
vi.mock("@/features/bookings/server/manage", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  authorise: () => Promise.resolve({ id: "3f1c7e52-1111-4222-8333-944455556666", version: 0 }),
}));
// Each step's island comes through `next/dynamic`, which renders nothing outside Next: the island stands in directly.
vi.mock("./visitor/island/steps", async () => {
  const [{ DateTimes }, { DetailsStep }] = await Promise.all([
    import("./visitor/island/date-times"),
    import("./visitor/island/details"),
  ]);
  return { DateTimesIsland: DateTimes, DetailsIsland: DetailsStep };
});

const { exampleFlow } = await import("./examples");
const { previewPage } = await import("@/features/previews/registry");
const { readFlowOffer } = await import("./visitor/flow");
const { BookingFlow } = await import("./visitor/flow-view");
const { flowAction } = await import("./visitor/server/actions");
const { rowReads } = await import("./visitor/server/read");
const { manageAction } = await import("./manage/actions");
const { TIME_REFUSALS } = await import("./server/respond");

/** Monday 1 March 2027, 8:00 in Berlin; the time that goes is Tuesday's, 10:00 to 11:00. */
const NOW = new Date("2027-03-01T07:00:00Z");
const DAY = "2027-03-02";
const START = wallToInstant("Europe/Berlin", 2027, 3, 2, 10, 0).instant.toISOString();
const END = wallToInstant("Europe/Berlin", 2027, 3, 2, 11, 0).instant.toISOString();
/** The same hour, once held by another booking, once by an event in a connected calendar. */
const BOOKED: Partial<AvailabilityRows> = {
  bookings: [{ start: START, end: END, before: 0, after: 0 }],
  busy: [],
};
const BUSY: Partial<AvailabilityRows> = { bookings: [], busy: [{ start: START, end: END }] };

const flow = exampleFlow("moritz-albrecht", "Moritz Albrecht", null);
const offer = readFlowOffer(flow?.offer);
const service = offer?.services[0];
const option = service?.options[0];
if (!flow || !offer || !service || !option) throw new Error("the example has no offer");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

describe("a time a connected calendar takes reads like one another visitor took", () => {
  for (const lang of LANGS) {
    it(`step 2 in ${lang}: the same page, "gone" and the nearest free times`, async () => {
      const found = previewPage("moritz-albrecht", "de", NOW);
      if (!found) throw new Error("no example page");
      const render = async (over: Partial<AvailabilityRows>) => {
        const reads = rowReads((fromDay, toDay) => ({
          ...flow.rows(fromDay, toDay),
          hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: 540, end: 1080 })),
          timeOff: [],
          counts: [],
          dailyCap: null,
          ...over,
        }));
        const element = await BookingFlow({
          username: "moritz-albrecht",
          keyLang: null,
          lang,
          found: {
            page: found.page,
            theme: found.preview.theme,
            legal: { name: "", address: "", email: "", phone: "" },
            booking: { offer: flow.offer, hours: null },
          },
          search: {
            service: service.id,
            place: option.placeId,
            minutes: String(option.minutes),
            start: START,
          },
          example: { slug: "moritz-albrecht", pageLocale: "de", reads },
        });
        return renderToStaticMarkup(element);
      };
      const [taken, busy] = [await render(BOOKED), await render(BUSY)];
      expect(busy).toContain(MESSAGES[lang].booking.flow.gone);
      expect(busy).toContain(MESSAGES[lang].booking.flow.nearest);
      expect(busy).toBe(taken);
    });
  }

  it("step 3 without JavaScript: the same way back to step 2, with the time that is gone", async () => {
    page.value = { booking: { offer: flow.offer } };
    const post = async (error: string) => {
      created.error = error;
      const form = new FormData();
      for (const [name, value] of Object.entries({
        form: "details",
        optionId: option.id,
        serviceId: service.id,
        startsAt: START,
        name: "Lea Kraus",
        email: "lea@example.org",
        phone: "+49 170 1234567",
        address: "Hauptstr. 1",
      }))
        form.set(name, value);
      return flowAction("moritz", "de", null, form).then(
        () => "no redirect",
        (failure: unknown) => (failure instanceof Error ? failure.message : ""),
      );
    };
    const taken = await post("taken");
    expect(taken).toContain(`start=${encodeURIComponent(START)}`);
    expect(await post("busy")).toBe(taken);
  });

  it("the island leads every refused time to step 2 too (its list is the server's)", () => {
    const source = readFileSync(new URL("./visitor/island/details.tsx", import.meta.url), "utf8");
    const list = /const TIME_ERRORS = (\[[^\]]+\]);/.exec(source)?.[1] ?? "[]";
    expect(JSON.parse(list)).toEqual([...TIME_REFUSALS]);
  });

  for (const lang of LANGS) {
    it(`the manage page's move in ${lang}: the same screen`, async () => {
      page.value = null;
      const OPTION = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
      const move = async (error: string, over: Partial<AvailabilityRows>) => {
        db.rpcs.set("booking_for_manage", () => ({
          data: {
            id: "3f1c7e52-1111-4222-8333-944455556666",
            reference: "LY-7K3M9Q",
            status: "confirmed",
            starts_at: "2027-03-03T09:00:00+00:00",
            ends_at: "2027-03-03T10:00:00+00:00",
            minutes: 60,
            service_id: "8c3f5e90-4d6f-4a01-9c2d-3e4f5a6b7c8d",
            option_id: OPTION,
            service_title: "Massage",
            price_mode: "free",
            price_cents: null,
            currency: "EUR",
            place: { kind: "studio", label: "Studio", detail: null },
            visitor: {
              name: "Lea",
              email: "lea@example.org",
              phone: null,
              address: null,
              note: null,
              locale: lang,
              time_zone: null,
            },
            expires_at: null,
            sequence: 0,
            token_version: 0,
            reschedules: 0,
            reschedule_max: 3,
            cancel_until: "2027-03-02T09:00:00+00:00",
            account: {
              username: "mila",
              display_name: "Mila Studio",
              time_zone: "Europe/Berlin",
              policy: null,
              payment_note: null,
              legal: null,
            },
          },
          error: null,
        }));
        db.rpcs.set("booking_visitor_reschedule", () => ({
          data: null,
          error: { code: "P0001", message: `linkyo:${error}` },
        }));
        db.rpcs.set("booking_availability", () => ({
          data: {
            timeZone: "Europe/Berlin",
            holidayRegion: null,
            slotStepMinutes: null,
            dailyCap: null,
            hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: 540, end: 720 })),
            overrides: [],
            timeOff: [],
            holidays: [],
            bookings: [],
            counts: [],
            options: [
              {
                id: OPTION,
                serviceId: "s",
                minutes: 60,
                before: 0,
                after: 0,
                minNoticeMinutes: 0,
                maxDaysAhead: 60,
                approval: "auto",
              },
            ],
            ...over,
          } satisfies AvailabilityRows,
          error: null,
        }));
        const form = new FormData();
        for (const [name, value] of Object.entries({
          op: "moveTo",
          token: "t",
          day: DAY,
          startsAt: START,
          idempotencyKey: "2f1d9c1e-6a8b-4c55-9d3e-0c7b2a4e5f61",
        }))
          form.set(name, value);
        const screen = await manageAction(lang, null, form);
        if (screen?.kind !== "move") throw new Error(`a ${screen?.kind ?? "missing"} screen`);
        // Every form gets a key of its own.
        return { ...screen, key: "" };
      };
      const taken = await move("taken", BOOKED);
      expect(taken.messages.map((message) => message.text)).toEqual([MESSAGES[lang].booking.flow.gone]);
      expect(taken.nearest?.slots).toHaveLength(3);
      expect(taken.nearest?.slots.map((slot) => slot.value)).not.toContain(START);
      expect(taken.days.map((day) => day.op)).toContain(`day:${addDays(DAY, 1)}`);
      expect(await move("busy", BUSY)).toEqual(taken);
    });
  }
});
