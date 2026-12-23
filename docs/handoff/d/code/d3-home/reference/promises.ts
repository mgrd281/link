import type { MessageRef, SiteState } from "./pricing";

/**
 * The three promises, in the one order every place shows them: the hero's pills and the cards. Words:
 * `marketing.trust.items.<key>` (`title`, `short` for the pills, `body`). Glyphs: ./promise-icons.ts.
 */
export const PROMISES = ["free", "privacy", "data"] as const;
export type PromiseKey = (typeof PROMISES)[number];

/** A promise's card text: "free for good" names the statistics only where pages are counted. */
export function promiseBody(promise: PromiseKey, state: SiteState): MessageRef {
  return { key: promise === "free" && !state.statistics ? "real.trustFree" : `trust.items.${promise}.body`, values: {} };
}
