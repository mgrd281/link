"use client";

import { toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ComponentType } from "react";

import type { NewPageSheetProps } from "./new-page-sheet";

/**
 * The sheet for a new page (`./new-page-sheet.tsx`). It and what writes a page come in their own file, loaded when "Neue
 * Seite" is first pressed: most visits to the list open a page that is there (ADR 0008). When the file does not come, the
 * list stays as it is and the next press tries again. Once opened it stays, so closing it is animated too.
 */
export function NewPageSheet(props: NewPageSheetProps) {
  const t = useTranslations("admin.creators.create");
  const [Body, setBody] = useState<ComponentType<NewPageSheetProps> | null>(null);
  const { open, onOpenChange } = props;
  const wanted = open && Body === null;
  useEffect(() => {
    if (!wanted) return undefined;
    let here = true;
    import("./new-page-sheet").then(
      (loaded) => {
        if (here) setBody(() => loaded.NewPageSheet);
      },
      () => {
        if (!here) return;
        onOpenChange(false);
        toast({ title: t("notLoaded"), tone: "danger" });
      },
    );
    return () => {
      here = false;
    };
  }, [wanted, onOpenChange, t]);
  return Body === null ? null : <Body {...props} />;
}
