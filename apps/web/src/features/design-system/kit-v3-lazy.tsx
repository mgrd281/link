"use client";

import dynamic from "next/dynamic";

/**
 * The kit's v3 pieces on /design, as their own chunk: rendered on the server (the page reads without JavaScript and
 * axe meets the same markup), loaded in the browser after the page's own code, so /design's first load does not
 * carry them (ADR 0127, D2.2).
 */
export const KitV3Lazy = dynamic(() => import("./kit-v3").then((module) => module.KitV3));
