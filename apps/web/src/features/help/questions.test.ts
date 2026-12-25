import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { billingQuestions, FAQ_KEYS, faqQuestions, type SiteState } from "@/features/marketing/pricing";
import { plainTags } from "@/features/marketing/pages/text";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { HELP_SLUGS } from "./articles";
import { BROWSER_ONLY, HELP_QUESTIONS, type HelpQuestion } from "./questions";

/** Help is the one place that holds every answer (D3.9): the home page's and /preise's questions stand in it once, with the same words. */
const FILES = { de, en, ar } as const;
const BASE: SiteState = { payments: false, statistics: true, publishing: true, tourDates: true, bookings: true, bookingReminders: true, fans: true };

describe("the website's questions in the help articles", () => {
  it("each is answered by exactly one article", () => {
    const asked = HELP_SLUGS.flatMap((slug) => HELP_QUESTIONS[slug] ?? []);
    expect([...asked].sort()).toEqual([...FAQ_KEYS, "billing" satisfies HelpQuestion].sort());
  });

  it("the home page points on to the article that answers the same question", () => {
    for (const question of faqQuestions(BASE, "de")) {
      const { more } = question;
      if ("article" in more) expect(HELP_QUESTIONS[more.article], question.key).toContain(question.key);
    }
  });

  it("format in every language and state, and an article that names a price is not in the iPhone app", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const t = createTranslator({
        locale,
        messages: FILES[locale],
        onError: (error) => {
          throw error;
        },
      });
      const words = (ref: { key: string; values: Record<string, string | number> }) => t.markup(`marketing.${ref.key}` as never, { ...ref.values, ...plainTags } as never);
      for (const payments of [false, true]) {
        const state = { ...BASE, payments };
        for (const slug of HELP_SLUGS) {
          const refs = (HELP_QUESTIONS[slug] ?? []).flatMap((ask) => (ask === "billing" ? billingQuestions(state, locale) : faqQuestions(state, locale).filter((entry) => entry.key === ask)));
          const text = refs.flatMap(({ q, a }) => [words(q), words(a)]).join("\n");
          expect(text, `${locale}, ${slug}`).not.toMatch(/[{}<>]/);
          if (/€|\bPro\b/.test(text)) expect(BROWSER_ONLY, `${locale}, ${slug}`).toContain(slug);
        }
      }
    }
  });
});
