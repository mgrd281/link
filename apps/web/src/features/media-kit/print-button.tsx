import { cn, Icon } from "@linkyo/ui";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";

import { textLink } from "@/features/directions/poster/portfolio-sections";
import { pressable } from "@/features/directions/poster/styles";

import { PrintButtonIsland } from "./print-island";

/** The secondary button of the kit: a line in the page's strong hairline, the page's own corners. */
export const kitSecondaryButton =
  "inline-flex min-h-control-xl items-center justify-center gap-2 rounded-creator-button border border-creator-line-strong px-6 text-body font-semibold text-creator-fg";

/**
 * "Save as PDF" (ADR 0095): its look, icon and words drawn here, where the kit is rendered, so the visitor's
 * browser loads no icon kit and no message for it; `PrintButtonIsland` only prints.
 */
export function PrintButton({ className }: { className?: string | undefined }) {
  const t = useTranslations("mediaKit.pdf");
  return (
    <PrintButtonIsland
      label={t("save")}
      preparing={t("preparing")}
      unsupported={t("unsupported")}
      copyLink={t("copyLink")}
      copied={t("copied")}
      className={cn(kitSecondaryButton, pressable, className)}
      copyClassName={cn("inline-flex min-h-touch-target items-center text-small", textLink)}
      icon={<Icon icon={Download} size="sm" className="shrink-0" />}
    />
  );
}
