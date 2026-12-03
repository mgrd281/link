"use client";

import dynamic from "next/dynamic";

import { useAppMode } from "@/features/app-mode/use-app-mode";

import { useSite } from "../site-context";
import { usePublishing } from "./publishing-context";

/*
 * Home's offer of manual publishing (publishing-intro.tsx, ADR 0098) comes in its own chunk, with what its button does
 * (actions.ts): the dashboard's first load carries neither (spec §11, "the intro card first"). It loads after Home's
 * first render, and only for an account that could be offered the switch. Home reaches the card only through here.
 */
const Intro = dynamic(() => import("./publishing-intro").then((module) => module.PublishingIntro), { ssr: false });

/** The offer, loaded only where it could show: the feature works here, the welcome flow is done, outside the iPhone app. */
export function PublishingIntroLazy() {
  const publishing = usePublishing();
  const app = useAppMode();
  const { site } = useSite();
  return publishing?.available && !app && site.onboarded ? <Intro /> : null;
}
