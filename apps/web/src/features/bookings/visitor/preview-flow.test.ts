import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { isPreviewFlow, previewFlow } from "@/features/bookings/previews";
import { CHILI_BOOKING_URL, chiliServiceUrl } from "@/features/previews/chili";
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
// Each step's island comes through `next/dynamic` (island/steps.tsx), which the server renders in place in the app;
// outside Next it would render nothing, so the islands stand in directly, as the server draws them.
vi.mock("./island/steps", async () => {
  const [{ DateTimes }, { DetailsStep }] = await Promise.all([import("./island/date-times"), import("./island/details")]);
  return { DateTimesIsland: DateTimes, DetailsIsland: DetailsStep };
});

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
    example: { slug: "chilimassage", pageLocale: lang, reads: rowReads(flow.rows), preview: { outside: flow.outside, links: flow.links, site: flow.site, unstated: flow.unstated, entries: flow.entries } },
  });
  return renderToStaticMarkup(element);
}

/** What a reader meets in a page: its words and the names given to its parts (aria-label), without the markup. */
const said = (html: string) =>
  html
    .replace(/<[^>]*?aria-label="([^"]*)"[^>]*>/gu, " $1 ")
    .replace(/<[^>]+>/gu, " ")
    .replaceAll("&amp;", "&")
    .replace(/\s+/gu, " ");

/** The days the week strip draws, in its order (`data-day` inside `[data-booking-strip]`). */
const stripDays = (html: string) => {
  const strip = html.slice(html.indexOf("data-booking-strip"), html.indexOf("data-booking-month"));
  return [...strip.matchAll(/data-day="(\d{4}-\d{2}-\d{2})"/gu)].map((match) => match[1]);
};

/** The option of a service (by its index in step 1) at a place and length. */
function option(lang: FlowLang, serviceIndex: number, kind: "studio" | "visit", minutes: number) {
  const offer = readFlowOffer(previewFlow("chilimassage", lang, "Chili Massage", null)?.offer);
  const service = offer?.services[serviceIndex];
  const place = offer?.places.find((item) => item.kind === kind);
  if (!service || !place) throw new Error("no option");
  return { service: service.id, place: place.id, minutes: String(minutes) };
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
      // The button opens the chosen treatment's own free times there; the banner his listing.
      expect(html).toContain(`href="${chiliServiceUrl("classic", "studio", 60).replaceAll("&", "&amp;")}" data-booking-outside=""`);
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
    expect(html).toContain("noch Hausbesuch wählen, Adresse angeben");
    expect(html).toContain(`href="${chiliServiceUrl("classic", "visit", 90)}" data-booking-outside=""`);
    expect(html).toContain("119\u00A0€");
  });

  it("step 1 lists what has no stated length, its prices isolated in Arabic", async () => {
    const html = await render("de", {});
    expect(html).toContain("Diese Preise nennen keine Dauer und sind hier deshalb nicht wählbar: Hot-Stone-Massage (99\u00A0€), Brasilianische Lymphmassage");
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

/** Monday 21 Dec 2026, 19:00 in Hamburg: his Monday hours run to 20:00, but Linkyo's own notice leaves no time today. */
const LATE = new Date("2026-12-21T18:00:00Z");

describe("a day without times in the preview is never called closed (review TRUTH-1)", () => {
  for (const lang of LANGS) {
    it(`${lang}: step 2 and its month, after his last time on a day he is open, say only that the day cannot be chosen here; the strip starts today`, async () => {
      vi.setSystemTime(LATE);
      try {
        const step2 = await render(lang, classic(lang, "studio", 60));
        const month = await render(lang, { ...classic(lang, "studio", 60), view: "month" });
        for (const html of [step2, month]) expect(said(html)).not.toMatch(/geschlossen|closed|مغلق|zu kurzfristig|too soon/iu);
        // No day already over is drawn: the strip opens on today in every language (de Monday, en Sunday, ar Saturday).
        const days = stripDays(step2);
        expect(days[0], lang).toBe("2026-12-21");
        expect(days).toHaveLength(7);
        const neutral = { de: "Dezember, hier nicht wählbar", en: "December, not available here", ar: "ديسمبر، لا يمكن اختياره هنا" }[lang];
        expect(said(step2)).toContain(neutral);
        expect(said(month)).toContain(neutral.replace(/^\S+ /u, ""));
      } finally {
        vi.setSystemTime(NOW);
      }
    });
  }
});

describe("the preview's steps name its third step as it is (review TRUTH-5, W2) and address nobody (W7)", () => {
  const third = { de: "Auf yipi", en: "On yipi", ar: "عبر yipi" } as const;
  const details = { de: "Angaben", en: "Details", ar: "بياناتك" } as const;
  for (const lang of LANGS) {
    it(`${lang}: steps 1, 2 and 3 call the third step "${third[lang]}", never "${details[lang]}"`, async () => {
      const steps = [await render(lang, {}), await render(lang, classic(lang, "studio", 60)), await render(lang, { ...classic(lang, "studio", 60), start: START })];
      for (const [index, html] of steps.entries()) {
        const list = /<ol aria-label="[^"]*"[^>]*>(.*?)<\/ol>/su.exec(html)?.[1] ?? "";
        expect(said(list), `step ${String(index + 1)}`).toContain(third[lang]);
        expect(said(list), `step ${String(index + 1)}`).not.toContain(details[lang]);
      }
    });
  }

  it("de: no step says du, dich, dir or dein to a visitor of a page that says Sie", async () => {
    const steps = [
      await render("de", {}),
      await render("de", classic("de", "studio", 60)),
      await render("de", { ...classic("de", "studio", 60), view: "month" }),
      await render("de", { ...classic("de", "studio", 60), start: START }),
      await render("de", { ...classic("de", "visit", 90), start: START }),
    ];
    for (const [index, html] of steps.entries()) expect(said(html), `page ${String(index + 1)}`).not.toMatch(/\b(du|dich|dir|dein\w*)\b/iu);
  });
});

describe("step 3 names his yipi entry (review TRUTH-4)", () => {
  it("de: the 90-minute lymphatic drainage is yipi's \u201e90 min Limpodrenage\u201c, the 60-minute back massage its copy entry", async () => {
    const lymph = await render("de", { ...option("de", 4, "studio", 90), start: START });
    expect(said(lymph)).toContain("Dort ist „90 min Limpodrenage“ im Studio schon ausgewählt: nur noch dieselbe Zeit wählen.");
    const back = await render("de", { ...option("de", 1, "visit", 60), start: START });
    expect(said(back)).toContain("Dort ist „60 min Kopie - Rücken-, Nacken- & Schultermassage“ schon ausgewählt: noch Hausbesuch wählen, Adresse angeben und dieselbe Zeit wählen.");
  });

  it("ar: the entry stays one left-to-right run inside the Arabic line", async () => {
    const html = await render("ar", { ...option("ar", 4, "studio", 90), start: START });
    expect(html).toContain("«\u206690 min Limpodrenage\u2069»");
  });
});
