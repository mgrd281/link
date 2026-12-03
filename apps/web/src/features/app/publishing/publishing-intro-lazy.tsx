"use client";

import dynamic from "next/dynamic";

import { useAppMode } from "@/features/app-mode/use-app-mode";

import { useSite } from "../site-context";
import { IntroCard } from "./intro-card";
import { useIntroDone } from "./intro-done";
import { usePublishing } from "./publishing-context";

/*
 * Home's offer of manual publishing (publishing-intro.tsx, ADR 0098) comes in its own chunk, with what its button does
 * (actions.ts): the dashboard's first load carries neither (spec §11, "the intro card first"). It loads after Home's
 * first render, and only for an account that will be offered the switch. Home reaches the card only through here.
 *
 * The card is Home's first item, so a card that appears late would push everything below it down (and move a tap
 * aimed at "Link hinzufügen"). So this wrapper decides first, from what the first load knows (the feature works, the
 * welcome flow is done, the mode is off, the offer was not used on this device, outside the iPhone app), and while the
 * chunk loads it shows the same card with its buttons `aria-disabled` (intro-card.tsx): the real one takes its place.
 */

/** While the chunk loads: the card itself, unless a switch is already on its way (the real card hides then too). */
function IntroLoading() {
  const publishing = usePublishing();
  return publishing?.busy ? null : <IntroCard />;
}

const Intro = dynamic(() => import("./publishing-intro").then((module) => module.PublishingIntro), { ssr: false, loading: IntroLoading });

/** The offer, loaded only where it will show. */
export function PublishingIntroLazy() {
  const publishing = usePublishing();
  const app = useAppMode();
  const { account, site } = useSite();
  const done = useIntroDone(account.id);
  return publishing?.available && !publishing.manual && !done && !app && site.onboarded ? <Intro /> : null;
}
