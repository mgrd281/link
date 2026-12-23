"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";

import { useAppMode } from "@/features/app-mode/use-app-mode";

import type { OfferCardProps } from "../home/offer-card";
import { installApp, useInstallVariant } from "./install-store";

/** localStorage: the Home hint has been shown in this browser (it shows once). */
export const INSTALL_HINT_KEY = "linkyo.installHint";

const never = () => () => undefined;

/** Shown before, or storage that cannot remember it (then it never shows: it would come back on every visit). */
function readShownBefore(): boolean {
  try {
    return window.localStorage.getItem(INSTALL_HINT_KEY) !== null;
  } catch {
    return true;
  }
}

function rememberShown() {
  try {
    window.localStorage.setItem(INSTALL_HINT_KEY, "shown");
  } catch {
    // Blocked storage was already read as "shown": nothing to remember.
  }
}

/**
 * Home's hint "Linkyo als App", where the browser itself offers to install it (Chrome and Edge on
 * computers, Android): one button for the browser's dialog and an X. It shows once in a browser: the
 * first Home that has the offer and room for it (`show`: no notice and no other offer, home/offers.tsx)
 * remembers it in localStorage, and it stays on that Home until it is dismissed, used, or Home is left.
 * While `show` is false nothing is decided and nothing is used up. Safari users find the steps in
 * Settings › Linkyo als App. Never in the iPhone app (app mode), and it is not used up there. Home hands in
 * its card (`Card`) and the icon, so this chunk imports nothing of the kit, not even its icons.
 */
export function InstallHint({ show, Card, icon }: { show: boolean; Card: ComponentType<OfferCardProps>; icon: OfferCardProps["icon"] }) {
  const t = useTranslations("app.install.hint");
  const variant = useInstallVariant();
  const app = useAppMode();
  const shownBefore = useSyncExternalStore(never, readShownBefore, () => true);
  const [visible, setVisible] = useState(false);
  const [decided, setDecided] = useState(false);
  if (show && !decided && !app && variant === "prompt" && !shownBefore) {
    setDecided(true);
    setVisible(true);
  }
  useEffect(() => {
    if (visible) rememberShown();
  }, [visible]);

  if (!show || !visible || variant !== "prompt") return null;
  return (
    <Card
      data-install-hint
      icon={icon}
      title={t.rich("title", { bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi> })}
      text={t("body")}
      action={t("install")}
      onAction={() => void installApp()}
      dismiss={t("dismiss")}
      onDismiss={() => setVisible(false)}
    />
  );
}
