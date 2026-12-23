"use client";

import { ConfirmDialog } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

/**
 * The question before a sheet of Buchungen throws typed values away ("Änderungen verwerfen?"), the same as in the
 * editor's sheets. `close` is for every way out (Escape, the X, "Abbrechen", a drag down, a click beside the sheet):
 * with nothing typed it closes at once. `question` stands beside the sheet.
 */
export function useDiscard(dirty: boolean, onClose: () => void): { close: () => void; question: ReactNode } {
  const t = useTranslations("app.edit");
  const [asking, setAsking] = useState(false);
  return {
    close: () => {
      if (dirty) setAsking(true);
      else onClose();
    },
    question: (
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("discardTitle")}
        description={t("discardBody")}
        confirmLabel={t("discard")}
        cancelLabel={t("keepEditing")}
        onConfirm={() => {
          setAsking(false);
          onClose();
        }}
      />
    ),
  };
}
