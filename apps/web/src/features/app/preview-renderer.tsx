"use client";

import type { ComponentProps } from "react";

import { PosterRenderer } from "@/features/directions/poster/renderer";

import { useBookingMerge } from "./booking-preview";

/**
 * The phone preview's renderer: with bookings on (plan B6 item 6), the page with the derived action and the booking
 * block's rows merged in (ADR 0110 §7). In the renderer's own lazy chunk, so the merge's door adds nothing to the
 * dashboard's first load.
 */
export function BookingPreviewRenderer({ account, page, ...props }: ComponentProps<typeof PosterRenderer> & { account: string }) {
  return <PosterRenderer {...props} page={useBookingMerge(page, account)} />;
}
