"use client";

import { icons } from "@linkyo/ui";
import dynamic from "next/dynamic";

import { PublishingIntroLazy, usePublishingOffer } from "../publishing/publishing-intro-lazy";
import { OfferCard } from "./offer-card";

/**
 * The install hint with what decides it (the browser's offer, the device: 1 KB that few owners ever see) comes after
 * Home's first render, in a chunk of its own. It stands under the next step, so its late arrival never moves that. It
 * gets the card and its icon from here: a chunk that imports from Home's first load would make the bundler cut that
 * into more, smaller chunks, and the kit's icons for every route, creator pages too (ADR 0104, Budgets). A chunk that
 * does not load is a hint less, not an error page.
 */
const InstallHint = dynamic(() => import("../install/install-hint").then((module) => module.InstallHint, () => () => null), { ssr: false });

/**
 * Home's two offers, under the next step and one at a time: manual publishing for an account that had its page before it
 * (ADR 0098), then Linkyo as an app. Both wait while Home has a notice (`quiet`). The install hint shows only once in a
 * browser, so it also waits for the answers that could still bring a notice (`pending`), or it would be used up unseen.
 */
export function HomeOffers({ quiet, pending }: { quiet: boolean; pending: boolean }) {
  const offer = usePublishingOffer();
  return (
    <>
      {offer && !quiet ? <PublishingIntroLazy /> : null}
      <InstallHint Card={OfferCard} icon={icons.install} show={!quiet && !pending && !offer} />
    </>
  );
}
