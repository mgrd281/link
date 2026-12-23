"use client";

import { KpiTile } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { refreshLive } from "../live";
import { LoadFailed } from "../orders/load";

/** Reads everything the real console shows once more, for every "Neu laden" in it. */
export function useRefresh(): { busy: boolean; refresh: () => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    // The pressed button stays where it is: a second press on it asks for nothing more.
    if (busy) return;
    setBusy(true);
    await refreshLive();
    setBusy(false);
  };
  return { busy, refresh };
}

/**
 * The one gate for everything drawn from customers. While they are read it shows the skeleton; after a failure the way
 * to read them again; with figures from before those figures, under a note that says so. `children` is a function:
 * nothing inside is drawn, or counted, from a list that is not there.
 *
 * `ready` and `failed` come from the screen's one `useCustomers()`. A role whose figures are withheld never gets here:
 * the screen shows `FiguresWithheld` before it.
 */
export function CustomersGate({ ready, failed, skeleton, children }: { ready: boolean; failed: boolean; skeleton: ReactNode; children: () => ReactNode }) {
  const t = useTranslations("admin.customers");
  const { busy, refresh } = useRefresh();
  if (!ready) return failed && !busy ? <LoadFailed onRetry={refresh} /> : skeleton;
  return (
    <>
      {failed ? <LoadFailed title={t("stale")} busy={busy} onRetry={refresh} /> : null}
      {children()}
    </>
  );
}

/**
 * The figures on their way: each tile with its label. Never `data-kpis`, which says that the figures are there.
 * `className` is the grid the figures will stand in.
 */
export function KpiSkeleton({ labels, className }: { labels: readonly string[]; className: string }) {
  const t = useTranslations("admin.customer");
  return (
    <>
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <dl data-kpis-loading aria-busy className={className}>
        {labels.map((label) => (
          <KpiTile key={label} label={label} value="" loading />
        ))}
      </dl>
    </>
  );
}
