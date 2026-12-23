"use client";

import { Card, Icon, icons, Skeleton } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { stripePublishableKey } from "@/lib/flags";

import { slotState } from "./checkout-state";
import { StripePaymentElement, type ConfirmPayment } from "./stripe-js";

/**
 * Where the payment form goes. Without a publishable key (phase 1) it says plainly that payment in
 * test mode is not set up yet, and the order button stays disabled, described by this box. With a key
 * it mounts Stripe's Payment Element for the session and reports `confirm` once the form is ready.
 * When the session could not be created (`failed`) or the form did not load, it says so in an alert
 * (the same box the disabled button is described by): the skeleton only shows while something is
 * still on its way.
 */
export function PaymentSlot({
  clientSecret,
  failed = false,
  statusId,
  onReady,
}: {
  /** The Checkout Session's client secret; null while it is created (or when that failed). */
  clientSecret: string | null;
  /** The session could not be created (the server refused, was unreachable or answered nonsense). */
  failed?: boolean;
  /** The id of the box that explains why the button is disabled. */
  statusId: string;
  onReady: (confirm: ConfirmPayment | null) => void;
}) {
  const t = useTranslations("checkout");
  const [formFailed, setFormFailed] = useState(false);
  const fail = useCallback(() => {
    setFormFailed(true);
    onReady(null);
  }, [onReady]);

  const state = slotState({ publishableKey: stripePublishableKey, failed: failed || formFailed, clientSecret });
  if (state === "notSetUp") {
    return (
      <Card size="sm" id={statusId} role="status" className="grid gap-1 border-line-strong">
        <p className="flex items-center gap-2 text-body font-semibold">
          <Icon icon={icons.billing} size="md" className="shrink-0 text-fg-secondary" />
          {t("notSetUp.title")}
        </p>
        <p className="text-small text-pretty text-fg-secondary">{t("notSetUp.body")}</p>
      </Card>
    );
  }
  if (state === "failed") {
    return (
      <Card as="p" size="sm" id={statusId} role="alert" className="flex items-start gap-2 border-line-strong text-body">
        <Icon icon={icons.error} size="md" className="mt-0.5 shrink-0 text-danger-strong" />
        {t("loadFailed")}
      </Card>
    );
  }
  if (state === "loading" || !clientSecret) return <Skeleton id={statusId} className="h-32 rounded-lg" />;
  return <StripePaymentElement publishableKey={stripePublishableKey} clientSecret={clientSecret} onReady={onReady} onError={fail} />;
}
