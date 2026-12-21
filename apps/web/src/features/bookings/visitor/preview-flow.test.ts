import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { isPreviewFlow, previewFlow } from "@/features/bookings/previews";
import { CHILI_BOOKING_URL } from "@/features/previews/chili";
import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { readFlowOffer, type FlowLang } from "./flow";
import { BookingFlow } from "./flow-view";
import { rowReads } from "./server/read";
import { previewWords } from "./server/words";

const MESSAGES = { de, en, ar } as const;

// The words as the server would read them, from the real message files; a GET, not a form's POST.
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale, namespace }: { locale: FlowLang; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: MESSAGES[locale], namespace: namespace as "booking" })),
}));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));

const LANGS = ["de", "en", "ar"] as const;
/** Monday 21 Dec 2026, 9:00 in Hamburg. */
const NOW = new Date("2026-12-21T08:00:00Z");
/** Monday 28 Dec 2026, 10:00 in Hamburg: inside his hours and his booking window. */
const START = "2026-12-28T09:00:00.000Z";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

/** The preview flow of Chili Massage in a language, as the route renders it, at a step the search names. */
async function render(lang: FlowLang, search: Record<string, string>): Promise<string> {
  const found = previewPage("chilimassage", lang, NOW);
  const flow = previewFlow("chilimassage", lang, "Chili Massage", null);
  if (!found || !flow || !isPreviewFlow("chilimassage")) throw new Error("no preview");
  const element = await BookingFlow({
    username: "chilimassage",
    keyLang: null,
    lang,
    found: { page: found.page, theme: found.preview.theme, legal: flow.legal, booking: { offer: flow.offer, hours: null } },
    search,
    example: { slug: "chilimassage", pageLocale: lang, reads: rowReads(flow.rows), preview: { outside: flow.outside, site: flow.site, unstated: flow.unstated } },
  });
  return renderToStaticMarkup(element);
}

/** The classic massage's option at a place and length. */
function classic(lang: FlowLang, kind: "studio" | "visit", minutes: number) {
  const offer = readFlowOffer(previewFlow("chilimassage", lang, "Chili Massage", null)?.offer);
  const service = offer?.services[0];
  const place = offer?.places.find((item) => item.kind === kind);
  const option = service?.options.find((item) => item.placeId === place?.id && item.minutes === minutes);
  if (!service || !place || !option) throw new Error("no option");
  return { service: service.id, place: place.id, minutes: String(minutes) };
}

describe("previewWords", () => {
  for (const lang of LANGS) {
    it(`has every word in ${lang}`, async () => {
      const words = await previewWords(lang, "Chili Massage", "yipi");
      const { dateTimes, ...flat } = words;
      const { dayOpen, ...times } = dateTimes;
      const strings = [...Object.entries(flat), ...Object.entries(times), ...Object.entries(dayOpen).map(([rule, text]) => [`dayOpen.${rule}`, text] as const)];
      expect(strings.length).toBeGreaterThan(18);
      for (const [key, text] of strings) expect(text.trim(), key).not.toBe("");
      expect(words.outside).toContain("yipi");
      expect(words.bannerBody.replaceAll("\u00A0", " ")).toContain("Chili Massage");
      expect(words.unstatedNote).toContain("{list}");
      expect(words.unstatedVisit).toContain("{price}");
    });
  }

  it("counts Arabic times in every plural category", async () => {
    const { dateTimes } = await previewWords("ar", "Chili Massage", "yipi");
    expect(Object.keys(dateTimes.dayOpen).toSorted()).toEqual(["few", "many", "one", "other", "two", "zero"]);
    for (const text of Object.values(dateTimes.dayOpen)) expect(text).toContain("{day}");
  });

  it("never calls a time free or a day booked out", async () => {
    for (const lang of LANGS) {
      const { dateTimes, gone, nearest } = await previewWords(lang, "Chili Massage", "yipi");
      const said = [dateTimes.times, dateTimes.nextFree, dateTimes.noTimes, dateTimes.legend, gone, nearest, ...Object.values(dateTimes.dayOpen)].join(" ");
      expect(said).not.toMatch(/frei|free|ausgebucht|fully booked|محجوز|متاح /i);
    }
  });
});

describe("the booking preview's steps (server-rendered, as without JavaScript)", () => {
  for (const lang of LANGS) {
    it(`step 3 in ${lang} has no form, no payment or cancellation line, and hands over to yipi`, async () => {
      const html = await render(lang, { ...classic(lang, "studio", 60), start: START });
      expect(html).toContain('data-booking-preview-end=""');
      for (const absent of ["<form", "<input", "<textarea", 'type="submit"', "formAction", "Bezahlt wird", "Absagen", "You pay", "cancel", "يتم الدفع", "الإلغاء"]) expect(html, absent).not.toContain(absent);
      expect(html).toContain(`href="${CHILI_BOOKING_URL}"`);
      expect(html).toContain('<bdi dir="ltr" class="text-small text-creator-fg-muted">yipi.life/p/vitaliiquandt</bdi>');
      expect(html).toContain('id="flow-title"');
      // The way back to his page in the address's language, and "Ändern" for both earlier steps.
      expect(html).toContain(`href="/${lang}/p/chilimassage"`);
      expect(html.match(/data-booking-preview=""/g)).toHaveLength(1);
    });
  }

  it("step 3 of a home visit names his radius and asks for the home visit on yipi", async () => {
    const html = await render("de", { ...classic("de", "visit", 90), start: START });
    expect(html).toContain("bis 20\u00A0km");
    expect(html).toContain("als Hausbesuch");
    expect(html).toContain("119\u00A0€");
  });

  it("step 1 lists what has no stated length, its prices isolated in Arabic", async () => {
    const html = await render("de", {});
    expect(html).toContain("Ohne angegebene Dauer, deshalb hier nicht wählbar: Hot-Stone-Massage (99\u00A0€), Brasilianische Lymphmassage");
    expect(html).toContain("Hausbesuch 120\u00A0€");
    const arabic = await render("ar", {});
    expect(arabic).toContain("(\u206699\u00A0€\u2069)");
    expect(arabic).toContain("زيارة منزلية \u2066120\u00A0€\u2069");
  });

  it("step 2 calls times possible, never free, and prints only the visit's radius", async () => {
    const html = await render("de", classic("de", "visit", 60));
    expect(html).toContain("Mögliche Zeiten");
    expect(html).not.toContain("Freie Zeiten");
    expect(html).not.toContain("Anfahrt wird eingeplant");
    expect(html).toContain("bis 20\u00A0km");
  });
});
