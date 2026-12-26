import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { FAN_LIST_CAP } from "@/features/fans/limits";
import { billingQuestions, faqQuestions, pricingPlans, pricingValues, type MessageRef, type SiteState } from "@/features/marketing/pricing";
import { promiseBody } from "@/features/marketing/promises";
import { REVISIONS, VAT_MODE } from "@/features/payments/prices";

import ar from "./ar.json";
import de from "./de.json";
import en from "./en.json";

/**
 * The pricing comparison (W-06) and every sentence around it say only what the code does: Free is
 * there now, Pro and the page service come with the start while payments are off, and a feature that
 * is live is never qualified as being built. Read through the same model the page and its structured
 * data use (features/marketing/pricing.ts), in all three languages.
 */
const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];

/** "Being built" in each language: never next to a feature that is live. */
const IN_THE_WORKS = /in Arbeit|in the works|قيد التطوير/i;
/** The live feature that used to carry it: the cookie-free statistics ("Statistik"). */
const STATISTICS = { de: /Analytics|Statistik/, en: /analytics|stats/i, ar: /إحصاء/ } as const;

/** The translator without its key types: the keys are built by the model. */
interface Loose {
  markup(key: string, values: Record<string, string | number | ((chunks: string) => string)>): string;
}

const plain = (locale: Locale) => {
  // A sentence that does not format (a value missing, a broken tag) fails the test instead of showing its key.
  const t = createTranslator({
    locale,
    messages: FILES[locale],
    namespace: "marketing",
    onError: (error) => {
      throw error;
    },
  }) as unknown as Loose;
  return ({ key, values }: MessageRef) => t.markup(key, { ...values, bdi: (chunks: string) => chunks });
};

/** Every combination of the build's switches. */
const STATES: SiteState[] = [false, true].flatMap((payments) =>
  [true, false].flatMap((statistics) =>
    [true, false].flatMap((publishing) =>
      [true, false].flatMap((tourDates) => [true, false].map((fans) => ({ payments, statistics, publishing, tourDates, bookings: false, fans }))),
    ),
  ),
);
/** A build with everything Free names: pages counted, manual publishing on, tour dates from Ticketmaster on, the fan list on. */
const FULL = { statistics: true, publishing: true, tourDates: true, bookings: false, fans: true } as const;
/** Free's lines in the program's order (PLAN I-13), the page's languages after media (ADR 0124), the fan list beside tour dates (ADR 0122). */
const FREE_ORDER = ["templates", "links", "media", "languages", "tourDates", "fans", "publishing", "statistics", "imprint"];

/** Every sentence the home page's pricing, FAQ and trust card show in a state. */
function sentences(locale: Locale, state: SiteState): string[] {
  const text = plain(locale);
  const lines = pricingPlans(state).flatMap((plan) => plan.lines.map((line) => text({ key: line.key, values: pricingValues(locale) })));
  const questions = [...faqQuestions(state, locale), ...billingQuestions(state, locale)].flatMap(({ q, a }) => [text(q), text(a)]);
  return [...lines, ...questions, text(promiseBody("free", state))];
}

describe("the pricing comparison", () => {
  it("keeps now apart from the start: Free now, Pro and the page service with the start while payments are off", () => {
    const plans = pricingPlans({ payments: false, ...FULL });
    expect(plans.map((plan) => [plan.id, plan.when])).toEqual([
      ["free", "now"],
      ["pro", "launch"],
      ["service", "launch"],
    ]);
    // Pro ships AI drafts with the start; its own domain, selling and sending e-mails to the fan list are planned
    // (ADR 0066; the list itself is Free, ADR 0122).
    const pro = plans.find((plan) => plan.id === "pro");
    expect(pro?.lines.filter((line) => line.when === "planned").map((line) => line.key)).toEqual(["pricing.pro.lines.domain", "pricing.pro.lines.assistants", "pricing.pro.lines.selling", "pricing.pro.lines.broadcasts"]);
    expect(pro?.lines.filter((line) => line.when !== "planned").every((line) => line.when === "launch")).toBe(true);
    // Hiding "Mit Linkyo gemacht" (ADR 0121) is decided by the server from the entitlement: it comes with Pro itself.
    expect(pro?.lines.find((line) => line.key === "pricing.pro.lines.credit")?.when).toBe("launch");
    expect(pricingPlans({ payments: true, ...FULL }).find((plan) => plan.id === "pro")?.lines.find((line) => line.key === "pricing.pro.lines.credit")?.when).toBe("now");
    // Free never claims it.
    expect(plans[0]?.lines.map((line) => line.key)).not.toContain("pricing.pro.lines.credit");
    // Nothing of Free is "coming": every Free line is there today.
    expect(plans[0]?.lines.every((line) => line.when === "now")).toBe(true);
  });

  it("lists Pro's own domain as there only once domains can be connected here (ADR 0125)", () => {
    const line = (state: SiteState) => pricingPlans(state)[1]?.lines.find((entry) => entry.key === "pricing.pro.lines.domain")?.when;
    expect(line({ payments: false, ...FULL })).toBe("planned");
    expect(line({ payments: false, ...FULL, domains: false })).toBe("planned");
    expect(line({ payments: false, ...FULL, domains: true })).toBe("launch");
    expect(line({ payments: true, ...FULL, domains: true })).toBe("now");
    expect(line({ payments: true, ...FULL, domains: false })).toBe("planned");
  });

  it("lists connecting AI assistants under Pro as there only once creators can connect one here (ADR 0144)", () => {
    const line = (state: SiteState) => pricingPlans(state)[1]?.lines.find((entry) => entry.key === "pricing.pro.lines.assistants")?.when;
    expect(line({ payments: false, ...FULL })).toBe("planned");
    expect(line({ payments: false, ...FULL, assistants: false })).toBe("planned");
    expect(line({ payments: false, ...FULL, assistants: true })).toBe("launch");
    expect(line({ payments: true, ...FULL, assistants: true })).toBe("now");
    // Never on Free, and never part of the page service.
    for (const plan of pricingPlans({ payments: true, ...FULL, assistants: true }).filter((entry) => entry.id !== "pro")) expect(plan.lines.some((entry) => entry.key.includes("assistants"))).toBe(false);
  });

  it("says in the FAQ what Pro holds: its own domain as part of it only once domains can be connected (ADR 0125)", () => {
    const first = (state: SiteState) => faqQuestions(state, "de").find((question) => question.key === "free")?.a.key;
    expect(first({ payments: true, ...FULL })).toBe("real.faqFreePaid");
    expect(first({ payments: true, ...FULL, domains: false })).toBe("real.faqFreePaid");
    expect(first({ payments: true, ...FULL, domains: true })).toBe("real.faqFreePaidDomains");
    for (const locale of LOCALES) {
      const text = plain(locale);
      const planned = { de: /eigene Domain, Verkauf/, en: /your own domain, selling/, ar: /النطاق الخاص والبيع/ }[locale];
      expect(text({ key: "real.faqFreePaid", values: {} }), locale).toMatch(planned);
      expect(text({ key: "real.faqFreePaidDomains", values: {} }), locale).not.toMatch(planned);
    }
  });

  it("sells Pro and the page service now once payments are on", () => {
    const plans = pricingPlans({ payments: true, ...FULL });
    expect(plans.map((plan) => plan.when)).toEqual(["now", "now", "now"]);
  });

  it("lists the cookie-free statistics as there today where pages are counted, and as planned where not", () => {
    const line = (statistics: boolean) => pricingPlans({ payments: false, ...FULL, statistics })[0]?.lines.find((entry) => entry.key.endsWith(".statistics"))?.when;
    expect(line(true)).toBe("now");
    expect(line(false)).toBe("planned");
  });

  it("lists manual publishing on Free as there today where the build has it, and as planned where not (ADR 0098)", () => {
    const free = (publishing: boolean) => pricingPlans({ payments: false, ...FULL, publishing })[0]?.lines ?? [];
    expect(free(true).find((entry) => entry.key === "pricing.free.lines.publishing")?.when).toBe("now");
    expect(free(false).find((entry) => entry.key === "pricing.free.lines.publishing")?.when).toBe("planned");
    // Free's lines in the program's order (PLAN I-13): publishing after media and tour dates, before the statistics.
    for (const publishing of [true, false]) {
      expect(free(publishing).map((entry) => entry.key.split(".").at(-1))).toEqual(FREE_ORDER);
    }
    // It is Free in every state: never a Pro line, never sold.
    for (const state of STATES) expect(pricingPlans(state).slice(1).flatMap((plan) => plan.lines.map((entry) => entry.key))).not.toContain("pricing.free.lines.publishing");
  });

  it("lists tour dates from Ticketmaster on Free right after media, there today only where the build has them (ADR 0104)", () => {
    const line = (state: SiteState) => pricingPlans(state)[0]?.lines.find((entry) => entry.key === "pricing.free.lines.tourDates")?.when;
    // Every state names the line in the same place; only the switch decides between "now" and "planned".
    for (const state of STATES) {
      expect(pricingPlans(state)[0]?.lines.map((entry) => entry.key.split(".").at(-1)), JSON.stringify(state)).toEqual(FREE_ORDER);
      expect(line(state), JSON.stringify(state)).toBe(state.tourDates ? "now" : "planned");
      // Free for every plan: never a Pro line, never sold.
      expect(pricingPlans(state).slice(1).flatMap((plan) => plan.lines.map((entry) => entry.key))).not.toContain("pricing.free.lines.tourDates");
    }
    // The live demo has no key (and its artists are samples): it says "planned", never "now" (spec §14 D12).
    expect(line({ payments: false, statistics: true, publishing: true, tourDates: false, bookings: false, fans: false })).toBe("planned");
  });

  it("lists the page's languages on Free in every state, there today on every build, never sold (ADR 0124)", () => {
    for (const state of STATES) {
      const plans = pricingPlans(state);
      expect(plans[0]?.lines.find((entry) => entry.key === "pricing.free.lines.languages")?.when, JSON.stringify(state)).toBe("now");
      expect(plans.slice(1).flatMap((plan) => plan.lines.map((entry) => entry.key))).not.toContain("pricing.free.lines.languages");
    }
  });

  it("lists the fan list on Free right after tour dates, there today only where creator pages take sign-ups (ADR 0122)", () => {
    const line = (state: SiteState) => pricingPlans(state)[0]?.lines.find((entry) => entry.key === "pricing.free.lines.fans")?.when;
    for (const state of STATES) {
      expect(pricingPlans(state)[0]?.lines.map((entry) => entry.key.split(".").at(-1)), JSON.stringify(state)).toEqual(FREE_ORDER);
      expect(line(state), JSON.stringify(state)).toBe(state.fans ? "now" : "planned");
      // On every plan: never a Pro or service line, never sold. Pro names only what it may add: sending to the list.
      const paid = pricingPlans(state).slice(1).flatMap((plan) => plan.lines.map((entry) => entry.key));
      expect(paid).not.toContain("pricing.free.lines.fans");
      expect(paid).not.toContain("pricing.pro.lines.list");
      expect(pricingPlans(state).find((plan) => plan.id === "pro")?.lines.find((entry) => entry.key === "pricing.pro.lines.broadcasts")?.when).toBe("planned");
    }
    // The live demo's forms are samples: it says "planned", never "now".
    expect(line({ payments: false, statistics: true, publishing: true, tourDates: false, bookings: false, fans: false })).toBe("planned");
  });

  it("asks different questions before and after the start, and never promises Pro's checkout before it", () => {
    const keys = (payments: boolean) => billingQuestions({ payments, ...FULL }, "de").map(({ q }) => q.key.split(".")[3]);
    expect(keys(false)).toEqual(["card", "when", "cancel", "service"]);
    expect(keys(true)).toEqual(["card", "pay", "cancel", "ends", "service"]);
  });
});

describe("pricing messages", () => {
  for (const locale of LOCALES) {
    it(`${locale}: no "in the works" beside the statistics where pages are counted`, () => {
      for (const state of STATES.filter((entry) => entry.statistics)) {
        const about = sentences(locale, state).filter((sentence) => STATISTICS[locale].test(sentence));
        expect(about.length, "the statistics are named").toBeGreaterThan(0);
        expect(
          about.filter((sentence) => IN_THE_WORKS.test(sentence)),
          JSON.stringify(state),
        ).toEqual([]);
      }
    });

    it(`${locale}: every sentence formats, with the prices from prices.ts`, () => {
      for (const state of STATES) {
        for (const sentence of sentences(locale, state)) {
          expect(sentence.trim().length).toBeGreaterThan(0);
          expect(sentence).not.toMatch(/[{}<>]/);
        }
      }
      const before = billingQuestions({ payments: false, ...FULL }, locale).map(({ a }) => plain(locale)(a)).join(" ");
      expect(before).toContain(String(pricingValues(locale).price));
      expect(before).toContain(String(pricingValues(locale).start));
    });

    it(`${locale}: the page service starts at the Start package's price, Pro costs its monthly price`, () => {
      const values = pricingValues(locale);
      const from = plain(locale)({ key: "pricing.service.from", values });
      expect(from).toContain(String(values.start));
      expect(from).not.toContain(String(values.price));
      expect(plain(locale)({ key: "pricing.pro.lines.drafts", values })).toContain(String(values.count));
    });

    it(`${locale}: Free names no app that is still being built`, () => {
      for (const line of Object.values(FILES[locale].marketing.pricing.free.lines)) {
        expect(line).not.toMatch(/iOS|in Arbeit|قيد التطوير|\(coming\)/i);
      }
    });

    it(`${locale}: the fan list's line names the cap from limits.ts, and Pro's line is about sending, not collecting`, () => {
      const values = pricingValues(locale);
      const cap = new Intl.NumberFormat(locale, { numberingSystem: "latn" }).format(FAN_LIST_CAP);
      expect(values.fanCap).toBe(cap);
      expect(plain(locale)({ key: "pricing.free.lines.fans", values })).toContain(cap);
      expect(FILES[locale].marketing.pricing.pro.lines).not.toHaveProperty("list");
      // The FAQ's paid answer plans the sending, never "an e-mail list" as if collecting were not there.
      expect(FILES[locale].marketing.real.faqFreePaid).not.toMatch(/E-Mail-Liste|email list|قائمة بريدية/i);
    });

    it(`${locale}: the tour dates line names Ticketmaster inside <bdi>, and formats as plain text`, () => {
      const raw = FILES[locale].marketing.pricing.free.lines.tourDates;
      expect(raw).toContain("<bdi>Ticketmaster</bdi>");
      expect(raw.replace(/<bdi>Ticketmaster<\/bdi>/g, "")).not.toMatch(/Ticketmaster|<|>/);
      expect(plain(locale)({ key: "pricing.free.lines.tourDates", values: pricingValues(locale) })).toContain("Ticketmaster");
    });
  }

  /** Words that say VAT is included, in each language. */
  const VAT_WORDS = { de: /Mehrwertsteuer/, en: /VAT/, ar: /ضريبة/ } as const;

  for (const locale of LOCALES) {
    it(`${locale}: the answers name VAT as the price configuration shows it (VAT_MODE), never otherwise`, () => {
      const answers = (vat: string) =>
        [false, true].flatMap((payments) => billingQuestions({ payments, ...FULL }, locale).map(({ a }) => plain(locale)({ key: a.key, values: { ...a.values, vat } }))).join(" ");
      expect(answers("standard19")).toMatch(VAT_WORDS[locale]);
      expect(answers("kleinunternehmer")).not.toMatch(VAT_WORDS[locale]);
      expect(pricingValues(locale).vat).toBe(VAT_MODE);
    });

    it(`${locale}: the page service's revision rounds come from prices.ts`, () => {
      const lines = ["pricing.service.lines.start", "pricing.service.lines.premium"].map((key) => plain(locale)({ key, values: pricingValues(locale) }));
      const rounds = { de: ["1 Änderungsrunde", `${String(REVISIONS.premium)} Änderungsrunden`], en: ["1 round of changes", `${String(REVISIONS.premium)} rounds of changes`], ar: ["جولة تعديل واحدة", `${String(REVISIONS.premium)} جولات تعديل`] }[locale];
      expect(REVISIONS.start).toBe(1);
      expect(lines[0]).toContain(rounds[0]);
      expect(lines[1]).toContain(rounds[1]);
    });
  }
});
