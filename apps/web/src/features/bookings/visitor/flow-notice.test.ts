import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { COMPANY } from "@/features/legal/company";
import { earlyEndHint, withdrawalForm, withdrawalNotice, type WithdrawalRight } from "@/features/legal/visitor-withdrawal";
import type * as Flags from "@/lib/flags";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

/**
 * Step 3 on a creator's own page (ADR 0110 §8 and §17): its notice (with whom the appointment is, the short word, the right to
 * object by itself, and behind "Mehr zum Datenschutz" the rest in its order), and what an appointment with a price adds: the
 * right to withdraw, how the contract comes about, the box for the early start and the order right above the button. The
 * offer is an example's; it is read as a live page's, so nothing of the example's own words is in it.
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
const LEGAL = { name: "Mara Seebach", address: "Musterstraße 1\n10115 Berlin", email: "mara@example.com", phone: "+49 30 1234567" };
/** The address of the legal notice, on one line where the law's text names it. */
const LINE = "Musterstraße 1, 10115 Berlin";
const AGREED = "0123456789abcdef";
const PAY = "Bar oder Karte, vor Ort";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

/** What a sentence says beside the creator's own particulars: where two service providers sit, and who keeps what longer. */
const SAYS = {
  de: { recipients: ["außerhalb der EU", "USA", "Singapur"], retention: ["E-Mail-Dienst", "E-Mail-Adresse", "Betreff", "länger"], proof: ["Name", "E-Mail-Adresse", "vereinbart", "13 Monate nach Vertragsschluss", "Rechte beider Seiten", "lit. c und f DSGVO"] },
  en: { recipients: ["outside the EU", "USA", "Singapore"], retention: ["e-mail service", "e-mail address", "subject", "longer"], proof: ["name", "e-mail address", "agreed", "13 months after the contract", "rights of both sides", "Art. 6(1)(c) and (f)"] },
  ar: { recipients: ["خارج الاتحاد الأوروبي", "الولايات المتحدة", "سنغافورة"], retention: ["خدمة البريد الإلكتروني", "عنوان بريدك الإلكتروني", "موضوع", "أطول"], proof: ["اسمك", "بريدك الإلكتروني", "اتُّفق", "13 شهرًا بعد إبرام العقد", "حقوق الطرفين", "6(1)(ج) و(و)"] },
} as const;

interface Shown {
  price?: "free" | "fixed";
  right?: WithdrawalRight;
  approval?: "auto" | "manual";
  /** The service's description; the example's own when left out. */
  description?: string | null;
  /** Step 3 unless another one is asked for; "closed": bookings are off. */
  step?: 1 | 2 | 3 | "closed";
  /** Drawn as an example flow draws it. */
  example?: boolean;
}

/** A step of the flow for a paid or a free option, as the server draws it. */
async function draw(lang: Lang, { price = "fixed", right = "standard", approval = "auto", description, step = 3, example = false }: Shown = {}): Promise<string> {
  const flow = exampleFlow(SLUG, "Sarah Neumann", null);
  const found = previewPage(SLUG, "de", NOW);
  if (!flow || !found) throw new Error("no example page");
  reads.live = rowReads(flow.rows, RETENTION);
  const raw = structuredClone(flow.offer) as {
    legal: typeof LEGAL;
    rules: { policy: string | null; paymentNote: string | null };
    services: { id: string; description: string | null; options: { id: string; placeId: string; minutes: number; priceMode: string; priceCents: number | null }[] }[];
  };
  raw.legal = LEGAL;
  raw.rules = { ...raw.rules, policy: "Bitte pünktlich.", paymentNote: PAY };
  for (const service of raw.services) for (const option of service.options) Object.assign(option, price === "fixed" ? { priceMode: price, priceCents: 9_000, withdrawal: right, agreed: AGREED, approval } : { priceMode: price, priceCents: null, approval });
  if (description !== undefined) for (const service of raw.services) service.description = description;
  const service = readFlowOffer(raw)?.services[0];
  const option = service?.options[0];
  if (!service || !option) throw new Error("no option");
  const base = {
    username: "studio",
    keyLang: null,
    lang,
    found: { page: found.page, theme: found.preview.theme, legal: LEGAL, booking: { offer: step === "closed" ? null : raw, hours: null } },
    ...(example ? { example: { slug: SLUG, pageLocale: "de", reads: rowReads(flow.rows) } } : {}),
  } as const;
  if (step === 1 || step === "closed") return renderToStaticMarkup(await BookingFlow({ ...base, search: {} }));
  const chosen = { service: service.id, place: option.placeId, minutes: String(option.minutes) };
  if (step === 2) return renderToStaticMarkup(await BookingFlow({ ...base, search: chosen }));
  const day = (await rowReads(flow.rows).days(option.id, "2027-03-02", "2027-03-19", NOW)) as { days: { slots: { start: string }[] }[] };
  const start = day.days.flatMap((item) => item.slots)[0]?.start;
  if (!start) throw new Error("no free time");
  return renderToStaticMarkup(await BookingFlow({ ...base, search: { ...chosen, start } }));
}

/** The notice of a paid or a free option. */
async function notice(lang: Lang, price: "free" | "fixed"): Promise<string> {
  const html = await draw(lang, { price });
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
const sentences = (html: string) => [...html.matchAll(/<(p|summary)\b[^>]*>(.*?)<\/\1>/gsu)].map((match) => text(match[2] ?? ""));

describe("step 3's notice on a creator's page", () => {
  for (const lang of LANGS) {
    const apart = (value: string) => (lang === "ar" ? `\u2068${value}\u2069` : value);
    const words = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: "booking.flow" });
    const who = { name: apart(LEGAL.name), address: apart(LEGAL.address), email: apart(LEGAL.email) };

    it(`${lang}: says with whom the appointment is, then the short word and the right to object, and the rest in its order`, async () => {
      const html = await notice(lang, "fixed");
      expect(sentences(html)).toEqual([
        words("details.traderPaid", who),
        words("notice.trader", { ...who, address: apart(LINE), phone: apart(LEGAL.phone) }),
        words("notice.linkyo", who),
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
        words("notice.proof"),
        words("notice.rights"),
        `${words("notice.imprint", who)}${words("notice.privacy")}`,
      ]);
      // Nobody has to open anything for the first five.
      expect(sentences(html.slice(0, html.indexOf("<details")))).toHaveLength(5);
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

    it(`${lang}: says for a price, and only then, what stays longer than the rest, for how long, why and on what basis`, async () => {
      const said = sentences(await notice(lang, "fixed"));
      const proof = said[said.indexOf(words("notice.retention", { days: RETENTION })) + 1];
      for (const word of SAYS[lang].proof) expect(proof).toContain(word);
      expect(sentences(await notice(lang, "free"))).not.toContain(words("notice.proof"));
    });

    it(`${lang}: calls the provider a trader for a price, and only then`, async () => {
      const line = (html: string) => text(/data-booking-trader=""[^>]*>(.*?)<\/p>/u.exec(html)?.[1] ?? "");
      expect(line(await notice(lang, "fixed"))).toBe(words("details.traderPaid", who));
      const free = await notice(lang, "free");
      expect(line(free)).toBe(words("details.traderFree", who));
      expect(text(free)).not.toContain(words("notice.linkyo", who));
      expect(text(free)).not.toContain(LEGAL.phone);
    });
  }
});

const PARTS = ["data-booking-withdrawal", "data-booking-contract", 'name="early"', "data-booking-order"] as const;

/** One element by its attribute, up to its end tag. */
const element = (html: string, attribute: string, tag: string) => {
  const at = html.indexOf(attribute);
  return at < 0 ? "" : html.slice(html.lastIndexOf(`<${tag}`, at), html.indexOf(`</${tag}>`, at) + tag.length + 3);
};

describe("step 3 of an appointment with a price", () => {
  for (const lang of LANGS) {
    const apart = (value: string) => (lang === "ar" ? `\u2068${value}\u2069` : value);
    const words = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: "booking.flow" });
    const submit = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: "booking.submit" });
    const who = { name: apart(LEGAL.name) };

    it(`${lang}: the notice, the right to withdraw, the contract, the box and the order, and nothing between the order and the button`, async () => {
      const html = await draw(lang);
      const at = ["data-booking-trader", "data-booking-object", ...PARTS, 'type="submit" class'].map((part) => html.indexOf(part, html.indexOf('id="booking-details"')));
      expect(at.every((place) => place > 0)).toBe(true);
      expect(at).toEqual(at.toSorted((a, b) => a - b));
      const order = html.indexOf('data-booking-order=""');
      const button = html.slice(html.indexOf("</section>", order) + "</section>".length);
      expect(button.startsWith('<button type="submit"')).toBe(true);
      expect(text(button.slice(0, button.indexOf("</button>")))).toBe(submit("bookPaid"));
    });

    it(`${lang}: says the right in one open sentence, and behind one tap the law's whole German text`, async () => {
      const part = element(await draw(lang), "data-booking-withdrawal", "section");
      const [open, full] = [part.slice(0, part.indexOf("<details")), part.slice(part.indexOf("<details"))];
      expect(text(open)).toBe(`${words("withdrawal.title")}${words("withdrawal.standard", who)}`);
      expect(text(element(full, "<summary", "summary"))).toBe(words("withdrawal.full"));
      expect(full).toContain('<div lang="de" dir="ltr"');
      const url = "http://localhost:3100/de/termin?widerruf=studio";
      const trader = { ...LEGAL, address: LINE };
      const said = [...full.matchAll(/<(p|h3|h4|li)\b[^>]*>(.*?)<\/\1>/gu)].map((match) => text(match[2] ?? ""));
      expect(said).toEqual([...withdrawalNotice(trader, url).map((line) => line.text), earlyEndHint(LEGAL.name), ...withdrawalForm(trader).map((line) => line.text)]);
      expect(full.match(/<ul\b/gu)).toHaveLength(1);
      expect(full).toContain(`<a href="${url}"`);
    });

    it(`${lang}: has a box nobody ticked, with the words the server keeps, and names the creator's terms as no limit to the right`, async () => {
      const html = await draw(lang);
      const box = element(html, 'name="early"', "label");
      expect(text(box)).toBe(words("early.label", who));
      expect(/<input[^>]*>/u.exec(box)?.[0]).toMatch(/type="checkbox"[^>]*required=""/u);
      expect(box).not.toContain("checked");
      expect(html).toContain(`name="agreed" value="${AGREED}"`);
      const terms = html.indexOf(words("terms.right"));
      expect(terms).toBeGreaterThan(html.indexOf("data-booking-terms"));
      expect(terms).toBeLessThan(html.indexOf('id="booking-details"'));
    });

    it(`${lang}: orders the service, the place, the time and the length for a total, paid with the creator`, async () => {
      const order = text(element(await draw(lang), "data-booking-order", "section"));
      const service = readFlowOffer(exampleFlow(SLUG, "Sarah Neumann", null)?.offer)?.services[0];
      const parts = [words("order.title"), service?.title ?? "-", words("order.when"), words("details.duration"), words("order.total"), "90", words("order.included"), words("details.payment", { name: apart("Sarah Neumann") })];
      const at = parts.map((part) => order.indexOf(part));
      expect(at.every((place) => place >= 0), order).toBe(true);
      expect(at).toEqual(at.toSorted((a, b) => a - b));
    });

    it(`${lang}: orders what the creator describes, every word of it, and has no row for a service without a description`, async () => {
      const described = "Haare waschen & schneiden,\nBeratung vorab: <30 Minuten>. ".repeat(5).trim();
      const order = element(await draw(lang, { description: described }), "data-booking-order", "section");
      expect(text(order).replaceAll("&lt;", "<").replaceAll("&gt;", ">")).toContain(`${words("order.description")}${described}`);
      expect(order).toContain('<bdi class="whitespace-pre-line">');
      expect(text(element(await draw(lang, { description: null }), "data-booking-order", "section"))).not.toContain(words("order.description"));
    });

    it(`${lang}: a request says when its contract is made, with the same parts`, async () => {
      const html = await draw(lang, { approval: "manual" });
      expect(text(element(html, "data-booking-contract", "p"))).toBe(words("contractRequest", who));
      expect(text(element(await draw(lang), "data-booking-contract", "p"))).toBe(words("contractBook"));
      for (const part of PARTS) expect(html).toContain(part);
      expect(text(html)).toContain(submit("requestPaid"));
    });

    it(`${lang}: without a right it says so, with no notice, no box and no word about one`, async () => {
      for (const right of ["leisure", "urgent"] as const) {
        const html = await draw(lang, { right });
        const part = element(html, "data-booking-withdrawal", "section");
        expect(text(part)).toBe(`${words("withdrawal.title")}${words(`withdrawal.${right}`)}`);
        expect(html).not.toContain('name="early"');
        expect(text(html)).not.toContain(words("terms.right"));
        expect(html).toContain('data-booking-order=""');
        expect(html).toContain(`name="agreed" value="${AGREED}"`);
      }
    });

    it(`${lang}: a free appointment has none of it, an example with a price neither`, async () => {
      for (const shown of [{ price: "free" }, { example: true }] as const) {
        const html = await draw(lang, shown);
        expect(html).toContain('id="booking-details"');
        for (const part of [...PARTS, 'name="agreed"', "data-booking-pay"]) expect(html, part).not.toContain(part);
        expect(text(html)).not.toContain(words("terms.right"));
      }
    });

    it(`${lang}: steps 1 and 2 say how it is paid under their title, only while something has a price`, async () => {
      const note = words("payWays", { name: apart("Sarah Neumann"), note: PAY });
      for (const step of [1, 2] as const) {
        const html = await draw(lang, { step });
        const line = element(html, "data-booking-pay", "p");
        expect(text(line)).toBe(note);
        expect(line).toContain(`<bdi>${PAY}</bdi>`);
        expect(html.indexOf("data-booking-pay")).toBeGreaterThan(html.indexOf('id="flow-title"'));
        expect(html.indexOf("data-booking-pay")).toBeLessThan(html.indexOf("<ol"));
        for (const other of [{ step, price: "free" }, { step, example: true }] as const) expect(await draw(lang, other)).not.toContain("data-booking-pay");
      }
    });
  }
});

describe("what Enter in a field of step 3 presses", () => {
  /** Every button that sends step 3's form, in the document's order: the first is the one a browser presses. */
  const buttons = (html: string) => [...html.matchAll(/<button\b[^>]*type="submit"[^>]*form="booking-details"[^>]*>/g)].map(([tag]) => tag);

  it("sends a free appointment, does nothing where something is ordered, and is never a language", async () => {
    for (const [price, disabled] of [["free", false], ["fixed", true]] as const) {
      const [first = "", ...others] = buttons(await draw("de", { price }));
      expect(first).toMatch(/\shidden=""/);
      expect(first).not.toContain("name=");
      expect(first.includes('disabled=""')).toBe(disabled);
      // The same step anew, and the other languages: each a whole form, also from one the island drew.
      expect(others.map((tag) => /value="([^"]+)"/.exec(tag)?.[1])).toEqual(["changed", "lang:en", "lang:ar", "lang:en", "lang:ar"]);
      for (const tag of others) expect(tag).toMatch(/enctype="multipart\/form-data"/i);
    }
    expect(buttons(await draw("de", { example: true }))).toEqual([]);
  });
});

describe("the way to the form 'Vertrag widerrufen'", () => {
  it("stands in the foot of every step and while nothing can be booked, never on an example", async () => {
    const link = { de: "Vertrag widerrufen", en: "Withdraw from contract", ar: "الانسحاب من العقد (Vertrag widerrufen)" } as const;
    for (const lang of LANGS) {
      for (const shown of [{ step: "closed" }, { step: 1 }, { step: 2 }, {}, { price: "free" }] as const) {
        const html = await draw(lang, shown);
        const foot = html.slice(html.indexOf("<footer"));
        const anchor = element(foot, "data-booking-revoke", "a");
        expect(text(anchor), JSON.stringify(shown)).toBe(link[lang]);
        expect(anchor).toContain(`href="/${lang}/termin?widerruf=studio"`);
        expect(foot.indexOf("data-booking-revoke")).toBeLessThan(foot.indexOf("/datenschutz"));
        // Unlike the legal links it has a frame of its own ("hervorgehoben", § 356a (1) BGB).
        expect(anchor).toContain(" border ");
        expect(foot.slice(foot.indexOf("<ul"))).not.toContain(" border ");
      }
      expect(await draw(lang, { example: true })).not.toContain("widerruf=");
    }
    expect(await draw("ar")).toContain('<bdi lang="de">Vertrag widerrufen</bdi>');
  });
});
