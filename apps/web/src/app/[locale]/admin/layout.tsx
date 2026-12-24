import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { OwnDocument } from "@/components/own-document";
import { Providers } from "@/components/providers";
import { AdminGate } from "@/features/admin/session";
import { BrandSplash } from "@/features/app/brand-splash";
import { ClientErrorIsland } from "@/features/errors/client-error/island";
import { GatedRouteCheck } from "@/features/errors/gated-route-check";
import { ClientMessages } from "@/i18n/client-messages-provider";
import { fittingStart } from "@/lib/csp-areas";
import { errorReportsEnabled } from "@/lib/flags";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The Linkyo team area: a signed-in account on the team; the gate checks it in the browser (demo).
 * As in /app, addresses that can never exist are answered next to the gate, with a real 404.
 */
export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // The team console's own words, tooltips and toasts (the root layout carries the website's only).
  return (
    <ClientMessages group="admin">
      <Providers>
        <GatedRouteCheck area="admin" />
        {errorReportsEnabled ? <ClientErrorIsland /> : null}
        <OwnDocument fits={fittingStart("team")} fallback={<BrandSplash />}>
          <AdminGate>{children}</AdminGate>
        </OwnDocument>
      </Providers>
    </ClientMessages>
  );
}
