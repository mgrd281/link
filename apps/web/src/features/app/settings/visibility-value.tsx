"use client";

import type { Visibility } from "@linkyo/blocks";
import { Icon, onHoldIcon } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { useSite } from "../site-context";

/*
 * A module of its own: the list of Settings shows this one word and must not load the whole screen it leads to
 * (ADR 0137, boundaries.test.ts).
 */

/** What the Settings row says about the page: paused, kept out of search engines, or public. */
export function visibilityState(value: Visibility | undefined): "paused" | "hidden" | "public" {
  if (value?.paused) return "paused";
  return value?.search === false ? "hidden" : "public";
}

/**
 * The Settings row's value: "Pausiert" (with the pause's glyph) or "Ohne Suchmaschinen"; nothing while
 * everything is the default (a demo page is not public, so the row never claims it is).
 */
export function VisibilityValue() {
  const t = useTranslations("app.visibility.state");
  const { doc } = useSite();
  const state = visibilityState(doc.profile.visibility);
  return state === "paused" ? (
    <span className="inline-flex items-center gap-1">
      <Icon icon={onHoldIcon} size="sm" />
      {t("paused")}
    </span>
  ) : (
    t(state)
  );
}
