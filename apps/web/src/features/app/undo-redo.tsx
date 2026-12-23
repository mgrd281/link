"use client";

import { IconButton, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { shortcutText, useApplePlatform } from "./keys";
import { useSite } from "./site-context";

/**
 * Undo / redo for everything on the page (also ⌘Z / ⇧⌘Z). In Arabic "back" points right, so the
 * arrows are mirrored there, like the chevrons elsewhere in the dashboard.
 */
export function UndoRedo() {
  const t = useTranslations("app");
  const { dispatch, canUndo, canRedo } = useSite();
  const apple = useApplePlatform();
  return (
    <div className="flex items-center gap-1">
      <IconButton icon={icons.undo} label={t("undo")} shortcut={shortcutText("undo", apple)} aria-disabled={!canUndo} onClick={() => dispatch({ type: "undo" })} />
      <IconButton icon={icons.redo} label={t("redo")} shortcut={shortcutText("redo", apple)} aria-disabled={!canRedo} onClick={() => dispatch({ type: "redo" })} />
    </div>
  );
}
