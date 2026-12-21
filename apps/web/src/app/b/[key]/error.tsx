"use client";

import { lazy, Suspense } from "react";

// The error view loads when the flow has failed, not with every step (ADR 0008).
const FlowError = lazy(() => import("@/features/bookings/visitor/flow-error"));

/**
 * The booking flow failed to render (DG2e): its own view in the default creator tone, in the flow's language, with
 * "Erneut versuchen" and the way back to the creator's page; never the product's global error page.
 */
export default function BookingError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Suspense fallback={null}>
      <FlowError retry={retry} />
    </Suspense>
  );
}
