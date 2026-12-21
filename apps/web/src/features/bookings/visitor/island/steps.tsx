"use client";

import dynamic from "next/dynamic";

/**
 * Each step's island as a chunk of its own (ADR 0110 §19): a page of the flow draws one step (every step change is a
 * page: plain links and GET forms), so it loads that step's island and nothing of the other's. The server still renders
 * the island (`ssr`), and Next preloads its chunk with the page's own, so it costs no second round trip.
 */
export const DateTimesIsland = dynamic(() => import("./date-times").then((module) => module.DateTimes));

/** Step 3, the code screen and the success view (`details.tsx`), likewise. */
export const DetailsIsland = dynamic(() => import("./details").then((module) => module.DetailsStep));
