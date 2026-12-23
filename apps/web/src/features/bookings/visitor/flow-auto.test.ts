import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { autoDark, schemeStyle } from "@/features/creator/auto-mode";
import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/**
 * The booking flow of a page that is dark in dark mode (D4 item 8): the rule stands inside the flow's own frame, on every
 * view of it, and a page without the switch prints what it printed before.
 */
const MESSAGES = { de, en, ar } as const;
type Lang = keyof typeof MESSAGES;

vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  bookingsEnabled: true,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: Lang; namespace: string }) =>
    Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "booking" })),
}));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
// Each step's island comes through `next/dynamic`, which renders nothing outside Next: the island stands in directly.
vi.mock("./island/steps", async () => {
  const [{ DateTimes }, { DetailsStep }] = await Promise.all([import("./island/date-times"), import("./island/details")]);
  return { DateTimesIsland: DateTimes, DetailsIsland: DetailsStep };
});

const { exampleFlow } = await import("../examples");
const { previewPage } = await import("@/features/previews/registry");
const { readFlowOffer } = await import("./flow");
const { BookingFlow } = await import("./flow-view");
const { rowReads } = await import("./server/read");

const SLUG = "moritz-albrecht";
/** Monday 1 March 2027, 8:00 in Berlin. */
const NOW = new Date("2027-03-01T07:00:00Z");

const flow = exampleFlow(SLUG, "Moritz Albrecht", null);
const service = readFlowOffer(flow?.offer)?.services[0];
const option = service?.options[0];
if (!flow || !service || !option) throw new Error("the example has no offer");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

async function render(theme: CreatorThemeConfig, lang: Lang, view: "services" | "times" | "unavailable"): Promise<string> {
  const found = previewPage(SLUG, "de", NOW);
  if (!found || !flow || !service || !option) throw new Error("no example page");
  const element = await BookingFlow({
    username: SLUG,
    keyLang: null,
    lang,
    found: {
      page: found.page,
      theme,
      legal: { name: "", address: "", email: "", phone: "" },
      booking: { offer: view === "unavailable" ? null : flow.offer, hours: null },
    },
    search: view === "times" ? { service: service.id, place: option.placeId, minutes: String(option.minutes) } : {},
    example: { slug: SLUG, pageLocale: "de", reads: rowReads(flow.rows) },
  });
  return renderToStaticMarkup(element);
}

describe("the booking flow of a page that is dark in dark mode", () => {
  for (const lang of ["de", "ar"] as const) {
    for (const view of ["services", "times", "unavailable"] as const) {
      it(`${view}, ${lang}: the rule is the frame's first child, and the rest is the light page`, async () => {
        const look = { template: "daylight", pairing: "elegant" } as const;
        const auto = await render({ ...look, mode: "auto" }, lang, view);
        const light = await render({ ...look, mode: "light" }, lang, view);
        const options = { rtlScript: lang === "ar" };
        const rule = schemeStyle(resolveCreatorTheme({ ...look, mode: "auto" }, options), autoDark({ ...look, mode: "auto" }, options));
        expect(rule).toContain("prefers-color-scheme:dark");
        expect(auto).toMatch(/^<div data-booking-frame="" style="[^"]*--creator-bg:[^"]*" class="[^"]*"><style>/);
        // React writes a style element's text as it is: the quotes of the selector stay quotes.
        expect(auto.replace(`<style>${rule}</style>`, "")).toBe(light);
      });
    }
  }

  it("prints no rule at all for any other mode", async () => {
    const example = previewPage(SLUG, "de", NOW)?.preview.theme ?? {};
    expect(example).not.toHaveProperty("mode");
    for (const theme of [example, { template: "daylight" }, { template: "daylight", mode: "dark" }, { template: "pulse", mode: "auto" }] as const) {
      const markup = await render(theme, "de", "services");
      expect(markup).not.toContain("<style");
      expect(markup).toMatch(/^<div data-booking-frame="" style="[^"]*" class="[^"]*"><header/);
    }
  });
});
