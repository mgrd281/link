"use client";

import { Button, Icon, icons, Spinner, Tooltip } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";

import { useSite } from "../site-context";
import { handOffFocus, usePublishing } from "./publishing-context";
import { usePublishBlock } from "./save-block";

/** A save shows as running only once it has taken this long, as the save status does: quick saves never flash. */
const SAVING_SETTLE = 1000;

/** True while a save has been running for a moment (the bar's button then shows the spinner, and stays usable). */
function useSlowSave(): boolean {
  const { save } = useSite();
  const saving = save === "saving";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!saving) return;
    const timer = window.setTimeout(() => setSlow(true), SAVING_SETTLE);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [saving]);
  return saving && slow;
}

/**
 * "Änderungen veröffentlichen" (ADR 0098), shown only while manual publishing is on and the saved page differs from
 * what visitors see. It opens the publish sheet.
 *
 * - `bar`: the top bar of phones and tablets, 44 px high. On phones only the glyph, the one of the settings row (an arrow
 *   up looked like "Teilen"); from `md` "Veröffentlichen" stands beside it. The whole label is its name and tooltip at
 *   every width. While a save runs its glyph is the spinner; it stays usable, because publishing saves first.
 * - `toolbar`: the screen's toolbar from `lg`, after the screen's own actions (the phone has the bar).
 * - `strip`: "View my page"'s strip, beside its status line.
 *
 * While a publish, a discard or a switch is on its way the button shows `loading`, is `aria-disabled` (never
 * `disabled`: keyboard focus stays) and says so through `aria-describedby`; a press then does nothing. The same while
 * nothing can be published (`usePublishBlock`: a failed save, a page too large, an unsaved legal notice): the reason
 * is its description, shown beside it in the strip (the toolbar has the rail's save status for it). The phone bar
 * shows the save status instead of the button then (`BarSlot`).
 */
export function PublishButton({ placement }: { placement: "bar" | "toolbar" | "strip" }) {
  const t = useTranslations("app.publishing");
  const tSave = useTranslations("app.save");
  const publishing = usePublishing();
  const block = usePublishBlock();
  const saving = useSlowSave();
  const noteId = useId();
  if (!publishing?.manual || !publishing.unpublished) return null;
  const { busy, openSheet } = publishing;
  const blocked = busy || block !== null;
  const open = () => {
    if (!blocked) openSheet();
  };
  // The bar's icon says "Änderungen sind noch nicht öffentlich" beside its name; every placement says "Wird
  // veröffentlicht …" while busy, and why nothing can be published while a save stands in the way.
  const note = busy ? t("busy") : block ? tSave(block) : placement === "bar" ? t("pending") : null;
  const described = note ? (
    <span id={noteId} className={block && !busy && placement === "strip" ? (block === "unsavedLegal" ? "text-small text-fg-secondary" : "text-small text-danger-strong") : "sr-only"}>
      {note}
    </span>
  ) : null;
  const common = {
    ref: handOffFocus,
    "aria-disabled": blocked ? true : undefined,
    "aria-describedby": note ? noteId : undefined,
    onClick: open,
  } as const;

  if (placement === "bar") {
    return (
      <span className="grid h-touch-target min-w-touch-target place-items-center md:px-1">
        <Tooltip content={t("buttonLong")}>
          {/* A phone's square reaches 44 px sideways too, as an icon button does. */}
          <Button {...common} variant="primary" aria-label={t("buttonLong")} aria-busy={busy || saving || undefined} className="max-md:w-icon-button max-md:px-0 max-md:before:-inset-x-0.5">
            {busy || saving ? <Spinner className="size-icon-md" /> : <Icon icon={icons.live} size="md" />}
            <span className="max-md:hidden">{t("button")}</span>
          </Button>
        </Tooltip>
        {described}
      </span>
    );
  }
  return (
    <>
      <Button {...common} variant="primary" size={placement === "toolbar" ? "md" : "sm"} icon={icons.live} loading={busy} className={placement === "toolbar" ? "hidden lg:inline-flex" : undefined}>
        {t("buttonLong")}
      </Button>
      {described}
    </>
  );
}
