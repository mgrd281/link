"use client";

import dynamic from "next/dynamic";

/*
 * The kit's six sheets carry every form of the kit and the check behind it (./validate-kit.ts, with the schema's Zod):
 * each comes in its own chunk when it first opens, as the block sheets do (../sheets-lazy.tsx), so the screen loads
 * without them (ADR 0137). The screen mounts a sheet to open it and takes it away to close it.
 */
export const ReachSheet = dynamic(() => import("./reach-sheet").then((module) => module.ReachSheet), { ssr: false });
export const UpdateNumbersSheet = dynamic(() => import("./update-numbers-sheet").then((module) => module.UpdateNumbersSheet), { ssr: false });
export const AudienceSheet = dynamic(() => import("./audience-sheet").then((module) => module.AudienceSheet), { ssr: false });
export const CollabSheet = dynamic(() => import("./collab-sheet").then((module) => module.CollabSheet), { ssr: false });
export const WorkSheet = dynamic(() => import("./work-sheet").then((module) => module.WorkSheet), { ssr: false });
export const OfferSheet = dynamic(() => import("./offer-sheet").then((module) => module.OfferSheet), { ssr: false });
