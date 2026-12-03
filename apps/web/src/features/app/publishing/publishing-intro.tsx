"use client";

import { Button, IconButton, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, useSyncExternalStore } from "react";

import { useAppMode } from "@/features/app-mode/use-app-mode";

import { Panel } from "../screen";
import { useSite } from "../site-context";
import { usePublishActions } from "./actions";
import { handOffFocus, usePublishing } from "./publishing-context";

/**
 * localStorage: Home's offer of manual publishing is done on this device for this account (ADR 0098). A per-viewer
 * convenience; nothing else of the feature is kept in the browser.
 */
export const introKey = (accountId: string) => `linkyo.app.publishingIntro.${accountId}`;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Done before. Storage that cannot be read answers no: the offer then shows, and dismissing it still hides it here. */
function readDone(accountId: string): boolean {
  try {
    return window.localStorage.getItem(introKey(accountId)) !== null;
  } catch {
    return false;
  }
}

/**
 * The offer is done for good on this device: dismissed, or the mode switched on or off anywhere (Settings' switch
 * calls this too). Storage that cannot keep it forgets it with the page.
 */
export function rememberIntroDone(accountId: string): void {
  try {
    window.localStorage.setItem(introKey(accountId), "1");
  } catch {
    // Nothing to keep it in: the card is hidden for as long as Home is open (below).
  }
  for (const listener of listeners) listener();
}

/**
 * "Änderungen erst zeigen, wenn sie fertig sind" (ADR 0098, owner decision D1): Home's one-tap offer of manual
 * publishing to accounts that had a page before it existed. New accounts start with it on (the welcome flow's
 * `startByDefault()`), so they never see this.
 *
 * Shown only where it can work (`available`), once the welcome flow is done, while the mode is off and nothing is
 * switching it, and never in Linkyo's iPhone app. "Einschalten" switches it on with the usual toast; the X hides the
 * card. Either, or switching the mode anywhere, hides it for good on this device.
 */
export function PublishingIntro() {
  const t = useTranslations("app.publishing");
  const titleId = useId();
  const app = useAppMode();
  const publishing = usePublishing();
  const actions = usePublishActions();
  const { account, site } = useSite();
  const stored = useSyncExternalStore(
    subscribe,
    () => readDone(account.id),
    () => true,
  );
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
  return (
    <Panel>
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-1">
          <h2 id={titleId} className="text-body font-semibold">
            {t("intro.title")}
          </h2>
          <p className="text-small font-regular text-fg-secondary">{t("intro.body")}</p>
        </div>
        {/* 32 px to look at; on touch screens a 48 px target (the kit's small button reaches only 36 px). */}
        <IconButton
          ref={handOffFocus}
          variant="ghost"
          size="sm"
          icon={icons.close}
          label={t("intro.dismiss")}
          className="-me-1 -mt-1 rounded-full pointer-coarse:before:-inset-2"
          onClick={dismiss}
        />
      </div>
      <Button
        ref={handOffFocus}
        variant="tinted"
        icon={icons.live}
        className="justify-self-start"
        loading={turning}
        aria-disabled={busy ? true : undefined}
        aria-describedby={titleId}
        onClick={() => void turnOn()}
      >
        {t("intro.on")}
      </Button>
    </Panel>
  );
}
