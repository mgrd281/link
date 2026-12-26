import type { FaqKey } from "@/features/marketing/pricing";

import type { HelpSlug } from "./articles";

/** A question an article answers with the website's own words: one of the home page's, or all of those about paying (/preise). */
export type HelpQuestion = FaqKey | "billing";

/**
 * Help is the one place that holds every answer (D3.9). What the home page or /preise already asks is not written a second
 * time: the article shows the same two messages after its body, so two answers cannot drift apart. Every such question
 * stands in exactly one article (questions.test.ts). Read by the help page on the server only: the dashboard loads the
 * list of articles (articles.ts), not this.
 */
export const HELP_QUESTIONS: Partial<Record<HelpSlug, readonly HelpQuestion[]>> = {
  willkommen: ["move"],
  design: ["own"],
  kosten: ["free", "billing"],
  "datenschutz-seite": ["banner", "data"],
};

/**
 * Not inside Linkyo's iPhone app (ADR 0087): what Linkyo costs and AI assistants, a part of Pro (no price and no "Pro"
 * there), and the website as an app on the phone, which only a browser can install.
 */
export const BROWSER_ONLY: readonly HelpSlug[] = ["kosten", "app", "ki-assistenten"];
