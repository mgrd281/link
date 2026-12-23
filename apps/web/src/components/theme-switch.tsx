"use client";

import { cn, Segmented, themeAutoIcon, themeDarkIcon, themeLightIcon } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

import { THEME_STORAGE_KEY } from "@/lib/theme-script";
import { touchSegmented } from "@/lib/touch";

/** Light, dark, or "system": nothing stored, so the page follows the device ("Automatic"). */
type Choice = "light" | "dark" | "system";
const EVENT = "ly-theme-change";

function readChoice(): Choice {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    /* storage unavailable: follow the device */
  }
  return "system";
}

function subscribe(onChange: () => void) {
  // Another tab (storage), another switch on this page (EVENT), a page the browser brings back from memory (pageshow).
  const events = ["storage", EVENT, "pageshow"];
  for (const name of events) window.addEventListener(name, onChange);
  return () => {
    for (const name of events) window.removeEventListener(name, onChange);
  };
}

function apply(choice: Choice) {
  // The browser's bars follow `data-theme` by themselves (the observer in lib/theme-script.ts).
  if (choice === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
  try {
    if (choice === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    /* storage unavailable: the choice still applies for this page view */
  }
  window.dispatchEvent(new Event(EVENT));
}

const CHOICES = [
  { value: "light", icon: themeLightIcon },
  { value: "dark", icon: themeDarkIcon },
  { value: "system", icon: themeAutoIcon },
] as const;

/**
 * Light, dark or Automatic, the same three choices everywhere (ADR 0127, D2.5): until somebody picks one, Automatic is
 * chosen and the page follows the device. Icons alone where room is short (the website's footer and header; every
 * segment keeps its name for screen readers), the words beside them with `words` (the dashboard's Settings).
 */
export function ThemeSwitch({
  size = "sm",
  words = false,
  label,
  className,
}: {
  size?: "sm" | "md";
  /** Show each choice's word beside its icon. */
  words?: boolean;
  /** The group's name when a visible label beside it says it differently (Settings: "Appearance"). */
  label?: string;
  className?: string;
}) {
  const t = useTranslations("common.theme");
  const choice = useSyncExternalStore(subscribe, readChoice, () => "system" as const);
  return (
    <Segmented<Choice>
      size={size}
      label={label ?? t("label")}
      value={choice}
      onValueChange={apply}
      // The bare icons are 44 px targets on a touch screen (they were 34 × 36).
      className={words ? className : cn(touchSegmented, className)}
      options={CHOICES.map(({ value, icon }) => ({ value, icon, label: t(value), iconOnly: !words }))}
    />
  );
}
