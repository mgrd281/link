import type { AbstractIntlMessages } from "next-intl";

import { pickMessages } from "@/i18n/client-messages";
import { routing, type Locale } from "@/i18n/routing";

/**
 * The words of a creator page's QR code on computers (ADR 0101), as the dashboard's previews read them. They speak the
 * page's language, not the dashboard's, so the routes that draw a preview (Settings › Sichtbarkeit, "View my page")
 * pass them in every language (`qrMessages`) and the preview nests a provider of its own (desktop-qr-inner.tsx), as
 * the media kit does (`kit-messages.ts`). Creator pages draw the box on the server and ship none of these words
 * (`"!creator.desktopQr"` in `CREATOR_ISLANDS`). A word the box starts reading must join this list:
 * `desktop-qr-preview.test.ts` renders every page language under every dashboard language and fails on a missing one.
 */
export const DESKTOP_QR_MESSAGE_PATHS = ["creator.desktopQr"] as const;

/** The box's words in one language, picked from that language's whole catalogue. */
export const desktopQrWords = (all: AbstractIntlMessages): AbstractIntlMessages => pickMessages(all, DESKTOP_QR_MESSAGE_PATHS);

/** The box's words in every language, as the route hands them to the dashboard. */
export type DesktopQrMessages = Readonly<Record<Locale, AbstractIntlMessages>>;

/** Reads each language's catalogue (`load`, the server's `getMessages`) and keeps the box's words. */
export async function loadDesktopQrMessages(load: (locale: Locale) => Promise<AbstractIntlMessages>): Promise<DesktopQrMessages> {
  const entries = await Promise.all(routing.locales.map(async (locale) => [locale, desktopQrWords(await load(locale))] as const));
  return Object.fromEntries(entries) as DesktopQrMessages;
}
