import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { preloadLinkyoFace } from "@/arabic-font-preload";
import { readBookingKey } from "@/features/bookings/address";
import { fontVariables } from "@/fonts";
import { isRtl, routing } from "@/i18n/routing";

import "../../globals.css";
import "../../creator-motion.css";
import "./flow.css";

/**
 * The booking flow's own root (ADR 0110 §2), beside `[locale]` and `u/[username]`: a root layout receives no search
 * parameters, so the language a visitor picks (`?lang=`) reaches it only through the key the proxy writes
 * (`/<username>/termin?lang=en` → `/b/<username>~en`). It reads that key and nothing else, so it can never fail: `lang`
 * and `dir`, the default creator tone (the flow's error view stands in it; each step sets the creator's own), the
 * error view's words in that language, and the creator pages' cross-fade between the steps (document navigations).
 */
// Linkyo's icon, as on creator pages (no browser asks for a /favicon.ico that is not there), and no numbers, addresses
// or e-mail addresses turned into links by the phone's browser in the summary and the success view.
export const metadata: Metadata = { icons: { icon: "/favicon.svg" }, formatDetection: { telephone: false, email: false, address: false } };

export default async function BookingLayout({ children, params }: { children: ReactNode; params: Promise<{ key: string }> }) {
  const { key } = await params;
  const read = readBookingKey(key);
  const language = read?.language ?? routing.defaultLocale;
  setRequestLocale(language);
  preloadLinkyoFace();
  const t = await getTranslations({ locale: language, namespace: "booking.flow" });
  const theme = resolveCreatorTheme({}, { rtlScript: isRtl(language) });
  const words = { title: t("errorTitle"), body: t("errorBody"), retry: t("retry"), back: t("errorBack"), home: read ? `/${read.username}` : "/" };
  return (
    <html lang={language} dir={isRtl(language) ? "rtl" : "ltr"} className={fontVariables}>
      <body className="min-h-dvh bg-creator-bg text-creator-fg" style={theme.cssVars}>
        {children}
        <script id="booking-flow-words" type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify(words).replaceAll("<", "\\u003c") }} />
      </body>
    </html>
  );
}
