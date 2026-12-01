import type { AbstractIntlMessages } from "next-intl";

import { pickMessages } from "@/i18n/client-messages";
import { routing, type Locale } from "@/i18n/routing";

/**
 * The words the kit's renderer reads (ADR 0095): its own namespace, and the few creator words it shares with the
 * page (the verified mark, the testimonials' "More quotes" and note, a project's link, the footer). The dashboard's
 * preview speaks the page's language, not the dashboard's, so the route passes these in every language
 * (`kitMessages`) and the preview wraps the kit in a provider of its own (`KitWords`). A word missing here shows its
 * key in the preview: `kit-preview.test.tsx` renders every language under every dashboard language and fails on it.
 */
export const KIT_MESSAGE_PATHS = [
  "mediaKit",
  "creator.verified",
  "creator.verifiedExample",
  "creator.madeWith",
  "creator.menu",
  "creator.imprint",
  "creator.privacy",
  "creator.report",
  "creator.trademarks",
  "creator.portfolio.moreQuotes",
  "creator.portfolio.quotesNote",
  "creator.portfolio.seeProject",
] as const;

/** The kit's words in one language, picked from that language's whole catalogue. */
export const kitWords = (all: AbstractIntlMessages): AbstractIntlMessages => pickMessages(all, KIT_MESSAGE_PATHS);

/** The kit's words in every language, as the route hands them to the dashboard. */
export type KitMessages = Readonly<Record<Locale, AbstractIntlMessages>>;

/** Reads each language's catalogue (`load`, the server's `getMessages`) and keeps the kit's words. */
export async function loadKitMessages(load: (locale: Locale) => Promise<AbstractIntlMessages>): Promise<KitMessages> {
  const entries = await Promise.all(routing.locales.map(async (locale) => [locale, kitWords(await load(locale))] as const));
  return Object.fromEntries(entries) as KitMessages;
}
