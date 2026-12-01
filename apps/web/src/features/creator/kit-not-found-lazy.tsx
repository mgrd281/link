"use client";

import dynamic from "next/dynamic";

/**
 * The media kit's not-found page, loaded when it is shown (ADR 0008, as `./not-found-lazy.tsx` does for the
 * creator pages' own). A module of its own: adding it to `./not-found-lazy.tsx` would add its loader to every
 * route whose not-found file reads that module (`/u/<name>`, its projects, the example projects).
 */
export const KitNotFound = dynamic(() => import("./kit-not-found").then((module) => module.KitNotFound));
