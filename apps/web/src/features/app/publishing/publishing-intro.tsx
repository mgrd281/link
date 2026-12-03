"use client";

import { useEffect, useState } from "react";

import { useAppMode } from "@/features/app-mode/use-app-mode";

import { useSite } from "../site-context";
import { usePublishActions } from "./actions";
import { IntroCard } from "./intro-card";
import { rememberIntroDone, useIntroDone } from "./intro-done";
import { usePublishing } from "./publishing-context";

/**
 * "Änderungen erst zeigen, wenn sie fertig sind" (ADR 0098, owner decision D1): Home's one-tap offer of manual
 * publishing to accounts that had a page before it existed. New accounts start with it on (the welcome flow's
 * `startByDefault()`), so they never see this.
 *
 * Shown only where it can work (`available`), once the welcome flow is done, while the mode is off and nothing is
 * switching it, and never in Linkyo's iPhone app. "Einschalten" switches it on with the usual toast; the X hides the
 * card. Either, or switching the mode anywhere, hides it for good on this device (intro-done.ts). The card itself is
 * intro-card.tsx, which Home also shows while this chunk loads (publishing-intro-lazy.tsx).
 */
export function PublishingIntro() {
  const app = useAppMode();
  const publishing = usePublishing();
  const actions = usePublishActions();
  const { account, site } = useSite();
  const stored = useIntroDone(account.id);
  // Dismissed while storage could not keep it: hidden until Home is left.
  const [dismissed, setDismissed] = useState(false);
  // This card's own "Einschalten" is on its way (other work hides the card while it runs).
  const [turning, setTurning] = useState(false);
  const manual = publishing?.manual === true;
  // Switched on anywhere (here, in Settings, by another device): the offer is used.
  useEffect(() => {
    if (manual) rememberIntroDone(account.id);
  }, [manual, account.id]);

  if (!publishing?.available || !actions || manual || stored || dismissed || app || !site.onboarded) return null;
  if (publishing.busy && !turning) return null;
  const { busy } = publishing;
  const { setManual } = actions;
  const turnOn = async () => {
    if (busy) return;
    setTurning(true);
    try {
      await setManual(true);
    } finally {
      setTurning(false);
    }
  };
  const dismiss = () => {
    setDismissed(true);
    rememberIntroDone(account.id);
  };
  return <IntroCard onTurnOn={() => void turnOn()} onDismiss={dismiss} turning={turning} busy={busy} />;
}
