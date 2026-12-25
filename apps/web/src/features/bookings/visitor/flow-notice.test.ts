import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { COMPANY } from "@/features/legal/company";
import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/**
 * Step 3's notice on a creator's own page (ADR 0110 §8 and §17): with whom the appointment is, the short word, the right to
 * object by itself, and behind "Mehr zum Datenschutz" the rest in its order. The offer is an example's; it is read as a
 * live page's, so nothing of the example's own words is in it.
 */
const MESSAGES = { de, en, ar } as const;
type Lang = keyof typeof MESSAGES;
const LANGS = ["de", "en", "ar"] as const;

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
const reads = vi.hoisted((): { live: unknown } => ({ live: null }));
vi.mock("./server/read", async (importOriginal) => ({ ...(await importOriginal<object>()), liveReads: () => reads.live }));

const { exampleFlow } = await import("../examples");
const { previewPage } = await import("@/features/previews/registry");
const { readFlowOffer } = await import("./flow");
const { BookingFlow } = await import("./flow-view");
const { rowReads } = await import("./server/read");

const SLUG = "sarah-neumann";
/** Monday 1 March 2027, 8:00 in Berlin; the appointment on the next Tuesday. */
const NOW = new Date("2027-03-01T07:00:00Z");
const RETENTION = 45;
const LEGAL = { name: "Mara Seebach", address: "Musterstraße 1, 10115 Berlin", email: "mara@example.com" };

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

/** What a sentence says beside the creator's own particulars: where two service providers sit, and who keeps what longer. */
const SAYS = {
  de: { recipients: ["außerhalb der EU", "USA", "Singapur"], retention: ["E-Mail-Dienst", "E-Mail-Adresse", "Betreff", "länger"] },
  en: { recipients: ["outside the EU", "USA", "Singapore"], retention: ["e-mail service", "e-mail address", "subject", "longer"] },
  ar: { recipients: ["خارج الاتحاد الأوروبي", "الولايات المتحدة", "سنغافورة"], retention: ["خدمة البريد الإلكتروني", "عنوان بريدك الإلكتروني", "موضوع", "أطول"] },
} as const;

/** The notice of a paid or a free option, as the server draws it. */
async function notice(lang: Lang, price: "free" | "fixed" | "from" | "on_request"): Promise<string> {
  const flow = exampleFlow(SLUG, "Sarah Neumann", null);
  const found = previewPage(SLUG, "de", NOW);
  if (!flow || !found) throw new Error("no example page");
  reads.live = rowReads(flow.rows, RETENTION);
  const raw = structuredClone(flow.offer) as { legal: typeof LEGAL; services: { id: string; options: { id: string; placeId: string; minutes: number; priceMode: string; priceCents: number | null }[] }[] };
  raw.legal = LEGAL;
  for (const service of raw.services) for (const option of service.options) Object.assign(option, { priceMode: price, priceCents: price === "fixed" || price === "from" ? 9_000 : null });
  const service = readFlowOffer(raw)?.services[0];
  const option = service?.options[0];
  if (!service || !option) throw new Error("no option");
  const base = { username: "studio", keyLang: null, lang, found: { page: found.page, theme: found.preview.theme, legal: { ...LEGAL, phone: "" }, booking: { offer: raw, hours: null } } } as const;
  const day = (await rowReads(flow.rows).days(option.id, "2027-03-02", "2027-03-19", NOW)) as { days: { slots: { start: string }[] }[] };
  const start = day.days.flatMap((item) => item.slots)[0]?.start;
  if (!start) throw new Error("no free time");
  const html = renderToStaticMarkup(await BookingFlow({ ...base, search: { service: service.id, place: option.placeId, minutes: String(option.minutes), start } }));
  const from = html.indexOf('data-booking-notice=""');
  expect(from, "the notice is drawn").toBeGreaterThan(0);
  return html.slice(html.lastIndexOf("<div", from), html.indexOf("</details>", from) + "</details>".length);
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/gu, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"');

/** The notice's sentences, one per paragraph (the two links are one paragraph), and the summary of the part to open. */
const sentences = (html: string) => [...html.matchAll(/<(p|summary)\b[^>]*>(.*?)<\/\1>/gu)].map((match) => text(match[2] ?? ""));

describe("step 3's notice on a creator's page", () => {
  for (const lang of LANGS) {
    const apart = (value: string) => (lang === "ar" ? `\u2068${value}\u2069` : value);
    const words = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: "booking.flow" });
    const who = { name: apart(LEGAL.name), address: apart(LEGAL.address), email: apart(LEGAL.email) };

    it(`${lang}: says with whom the appointment is, then the short word and the right to object, and the rest in its order`, async () => {
      const html = await notice(lang, "fixed");
      expect(sentences(html)).toEqual([
        words("details.traderPaid", who),
        words("notice.short", who),
        words("notice.object", who),
        words("notice.more"),
        words("notice.controller", who),
        words("notice.processor", who),
        words("notice.own", { contact: apart(COMPANY.email) }),
        words("notice.purpose"),
        words("notice.noShow", who),
        words("notice.recipients", who),
        words("notice.retention", { days: RETENTION }),
        words("notice.rights"),
        `${words("notice.imprint", who)}${words("notice.privacy")}`,
      ]);
      // Nobody has to open anything for the first three.
      expect(sentences(html.slice(0, html.indexOf("<details")))).toHaveLength(3);
      expect(html.slice(html.indexOf("data-booking-object"), html.indexOf("<details"))).toContain(LEGAL.email);
      expect(html).toContain(`href="/${lang}/datenschutz#terminbuchung"`);
      expect(html).not.toContain("creator-pages");
    });

    it(`${lang}: names the countries outside the EU, what the e-mail service keeps longer, and where to object to Linkyo`, async () => {
      const said = sentences(await notice(lang, "free"));
      const [own, recipients, retention] = [said[6], said[9], said[10]];
      expect(own).toContain(apart(COMPANY.email));
      for (const word of SAYS[lang].recipients) expect(recipients).toContain(word);
      expect(retention).toContain(String(RETENTION));
      for (const word of SAYS[lang].retention) expect(retention).toContain(word);
    });

    it(`${lang}: calls the provider a trader for every price, and only then`, async () => {
      const line = (html: string) => text(/data-booking-trader=""[^>]*>(.*?)<\/p>/u.exec(html)?.[1] ?? "");
      for (const price of ["fixed", "from", "on_request"] as const) expect(line(await notice(lang, price)), price).toBe(words("details.traderPaid", who));
      expect(line(await notice(lang, "free"))).toBe(words("details.traderFree", who));
    });
  }
});
