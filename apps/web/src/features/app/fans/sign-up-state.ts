"use client";

import { accountStore } from "@/features/account/store";

import { legalStatus } from "../legal";
import { useSite } from "../site-context";

import { useFanListAvailable } from "./availability";

/**
 * Whether the page's sign-up blocks reach visitors (ADR 0122), as the public page decides it (public-page.ts):
 * "shown" in the demo (a sample) and on real pages once the fan list is on and the legal notice complete; "legal"
 * while only the notice is missing; "off" before the fan list is on (and while that is being asked).
 */
export type SignUpsState = "shown" | "legal" | "off";

export function signUpsState(demo: boolean, available: boolean | null, legalComplete: boolean): SignUpsState {
  if (demo) return "shown";
  if (available !== true) return "off";
  return legalComplete ? "shown" : "legal";
}

export function useSignUpsShown(): SignUpsState {
  const { site } = useSite();
  return signUpsState(accountStore.demo, useFanListAvailable(), legalStatus(site.legal) === "complete");
}
