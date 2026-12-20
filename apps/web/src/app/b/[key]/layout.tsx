import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { readBookingKey } from "@/features/bookings/address";
import { fontVariables } from "@/fonts";
import { isRtl, routing } from "@/i18n/routing";

import "../../globals.css";

/**
 * The booking flow's own root (ADR 0110 §2), beside `[locale]` and `u/[username]`: a root layout receives no search
 * parameters, so the language a visitor picks (`?lang=`) reaches it only through the key the proxy writes
 * (`/<username>/termin?lang=en` → `/b/<username>~en`). It reads that key and nothing else, so it can never fail: `lang`
 * and `dir` only. A key without a language is the root's default here; the route leads such an address to the page's
 * own language when that differs (app/b/[key]/page.tsx).
 */
export default async function BookingLayout({ children, params }: { children: ReactNode; params: Promise<{ key: string }> }) {
  const { key } = await params;
  const language = readBookingKey(key)?.language ?? routing.defaultLocale;
  setRequestLocale(language);
  return (
    <html lang={language} dir={isRtl(language) ? "rtl" : "ltr"} className={fontVariables}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
