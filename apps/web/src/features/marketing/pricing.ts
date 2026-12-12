import { FAN_LIST_CAP } from "@/features/fans/limits";
import { formatEuro, PRICES, PRO_DRAFTS, REVISIONS, VAT_MODE } from "@/features/payments/prices";

/**
 * What the website may say about plans, prices and counting, as data: the pricing comparison, its
 * questions about paying and cancelling, the FAQ and the home page's structured data all read it, so
 * they never disagree. Pure; `siteState()` (./site-state.ts) reads the switches of the running build.
 * Message keys are under `marketing`; Arabic messages wrap Latin words and figures in `<bdi>`, so a
 * page renders them with `t.rich` and structured data reads them as plain text (`t.markup`).
 */
export interface SiteState {
  /** Contracts can be made (NEXT_PUBLIC_PAYMENTS test or live, with real accounts): Pro and the page service can be bought. */
  payments: boolean;
  /** Creator pages are counted (the demo's sample numbers, or real accounts with LINKYO_ANALYTICS=on). */
  statistics: boolean;
  /** "Manuell veröffentlichen" ships (ADR 0098): always in the demo, with real accounts once NEXT_PUBLIC_MANUAL_PUBLISHING=1. */
  publishing: boolean;
  /**
   * Tour dates from Ticketmaster run (ADR 0104): only with real accounts and TICKETMASTER_API_KEY, never in the demo
   * (its sample artists are not the real thing).
   */
  tourDates: boolean;
  /**
   * Creator pages take sign-ups to the creator's fan list (ADR 0122): only with real accounts, `LINKYO_FANS=on` and
   * e-mail that goes out (`fanListEnabled()`), never in the demo (its forms are samples). On every plan.
   */
  fans: boolean;
  /**
   * Creators can connect their own domain (ADR 0125): real accounts with the Vercel token and project set. Absent counts
   * as off, so the line says "planned".
   */
  domains?: boolean;
  /**
   * Creators can connect AI assistants over MCP (ADR 0126): only with real accounts and LINKYO_MCP=on
   * (`mcpAvailable()`). Optional, so the website's own states (pricing, features) need not name it.
   */
  assistants?: boolean;
}

/** One switch of `SiteState`: what a help article may follow (`HelpArticle.requires`). */
export type SiteStateKey = keyof SiteState;

/** "now": it is there today. "launch": it comes when Linkyo starts selling (payments on). "planned": later. */
export type When = "now" | "launch" | "planned";

export type PlanId = "free" | "pro" | "service";

/** A message under `marketing`, with the values it takes. */
export interface MessageRef {
  key: string;
  values: Record<string, string | number>;
}

/** A line of a plan, and when it is there. */
export interface PlanLine {
  key: string;
  when: When;
}

export interface Plan {
  id: PlanId;
  /** Whether the plan itself can be had today, or comes with the start. */
  when: "now" | "launch";
  lines: PlanLine[];
}

/**
 * Free, Pro and the page service side by side, each line marked "now", "launch" or "planned". Free
 * is there today. Pro (ADR 0066: AI drafts; hiding "Mit Linkyo gemacht", ADR 0121; its own domain once the switch is
 * on, ADR 0125; selling and sending e-mails to the fan list are planned) and the page service come with the start while
 * payments are off. The cookie-free statistics are a
 * Free line that is there today wherever pages are counted; where they are not, the line says it is
 * planned instead of claiming it. Manual publishing, tour dates from Ticketmaster and the fan list are Free lines
 * the same way (ADR 0098, ADR 0104, ADR 0122; no plan gate): there today where the build has them, planned where
 * not. Free's lines keep the program's order (PLAN I-13), the fan list beside tour dates (both come from the page's
 * blocks): templates, links, media, languages (ADR 0124: on every build and plan), tourDates, fans, publishing,
 * statistics, imprint.
 */
export function pricingPlans(state: SiteState): Plan[] {
  const sold: "now" | "launch" = state.payments ? "now" : "launch";
  return [
    {
      id: "free",
      when: "now",
      lines: [
        { key: "pricing.free.lines.templates", when: "now" },
        { key: "pricing.free.lines.links", when: "now" },
        { key: "pricing.free.lines.media", when: "now" },
        // One page in several languages (ADR 0124): every build, every plan, no switch.
        { key: "pricing.free.lines.languages", when: "now" },
        { key: "pricing.free.lines.tourDates", when: state.tourDates ? "now" : "planned" },
        { key: "pricing.free.lines.fans", when: state.fans ? "now" : "planned" },
        { key: "pricing.free.lines.publishing", when: state.publishing ? "now" : "planned" },
        { key: "pricing.free.lines.statistics", when: state.statistics ? "now" : "planned" },
        { key: "pricing.free.lines.imprint", when: "now" },
      ],
    },
    {
      id: "pro",
      when: sold,
      lines: [
        { key: "pricing.pro.lines.drafts", when: sold },
        // Hiding "Mit Linkyo gemacht" (ADR 0121): public_page() decides it from the entitlement, so it comes with Pro itself.
        { key: "pricing.pro.lines.credit", when: sold },
        { key: "pricing.pro.lines.free", when: sold },
        // Its own domain (ADR 0125): a Pro line once domains can be connected here, planned until then.
        { key: "pricing.pro.lines.domain", when: state.domains === true ? sold : "planned" },
        { key: "pricing.pro.lines.selling", when: "planned" },
        // Collecting addresses is Free (`pricing.free.lines.fans`); writing to them from Linkyo is what Pro may add (ADR 0122).
        { key: "pricing.pro.lines.broadcasts", when: "planned" },
      ],
    },
    {
      id: "service",
      when: sold,
      lines: [
        { key: "pricing.service.lines.start", when: sold },
        { key: "pricing.service.lines.premium", when: sold },
      ],
    },
  ];
}

/**
 * The values every pricing message may use, all from the price configuration (ADR 0066): the prices
 * (gross), Pro's AI drafts, the revision rounds of each service package, how VAT is shown
 * (`vat`: "standard19" says "VAT included", a small business says nothing about VAT), and the fan list's cap
 * (`fanCap`, FAN_LIST_CAP in Latin digits with the language's grouping, ADR 0122).
 */
export function pricingValues(locale: "de" | "en" | "ar"): Record<string, string | number> {
  return {
    price: formatEuro(PRICES["pro-monthly"].amountCents, locale),
    start: formatEuro(PRICES["service-start"].amountCents, locale),
    premium: formatEuro(PRICES["service-premium"].amountCents, locale),
    count: PRO_DRAFTS,
    startRounds: REVISIONS.start,
    premiumRounds: REVISIONS.premium,
    vat: VAT_MODE,
    fanCap: new Intl.NumberFormat(locale, { numberingSystem: "latn" }).format(FAN_LIST_CAP),
  };
}

export interface QuestionRef {
  q: MessageRef;
  a: MessageRef;
}

/** The questions about paying and cancelling, while payments are off and once they are on. */
const BILLING = {
  off: ["card", "when", "cancel", "service"],
  on: ["card", "pay", "cancel", "ends", "service"],
} as const;

/** Questions asked in both states whose answer differs: `aOff` before the start, `aOn` after it. */
const BY_STATE = new Set<string>(["cancel", "service"]);

/**
 * Paying and cancelling, in what the code does today. While payments are off nothing can be bought:
 * the answers say that Pro and the page service come with the start and what they will cost. With
 * payments on they say how Pro is paid and cancelled (checkout.pro, ADR 0066 §7) and what stays when
 * Pro ends. Message keys: `marketing.pricing.billing.items.<key>.{q,a}` (or `aOff`/`aOn`).
 */
export function billingQuestions(state: SiteState, locale: "de" | "en" | "ar"): QuestionRef[] {
  const values = pricingValues(locale);
  return BILLING[state.payments ? "on" : "off"].map((key) => {
    const base = `pricing.billing.items.${key}`;
    const answer = BY_STATE.has(key) ? `${base}.${state.payments ? "aOn" : "aOff"}` : `${base}.a`;
    return { q: { key: `${base}.q`, values }, a: { key: answer, values } };
  });
}

/**
 * The FAQ's questions, in order (`count`: how many `marketing.faq.items` there are). The first answer
 * ("Is Linkyo really free?") names the cookie-free statistics as free only where pages are counted
 * (otherwise it says they are planned), and, where Pro can be bought, what Pro holds (its own domain once creators can
 * connect one, ADR 0125; planned until then).
 */
export function faqQuestions(state: SiteState, count: number): QuestionRef[] {
  const first = state.payments ? (state.domains === true ? "real.faqFreePaidDomains" : "real.faqFreePaid") : state.statistics ? "faq.items.0.a" : "real.faqFree";
  return Array.from({ length: count }, (_, index) => ({
    q: { key: `faq.items.${String(index)}.q`, values: {} },
    a: { key: index === 0 ? first : `faq.items.${String(index)}.a`, values: {} },
  }));
}

/** The third trust card ("free for good"): it names the statistics only where pages are counted. */
export function freeTrustBody(state: SiteState): MessageRef {
  return { key: state.statistics ? "trust.items.2.body" : "real.trustFree", values: {} };
}
