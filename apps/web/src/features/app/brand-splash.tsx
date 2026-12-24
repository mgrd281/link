"use client";

import { LogoSymbol, Spinner } from "@linkyo/ui";
import { useTranslations } from "next-intl";

/** The admin console's loading screen: the Linkyo symbol and a spinner (its layout is not the dashboard's). */
export function BrandSplash() {
  const t = useTranslations("app");
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas">
      <div className="grid justify-items-center gap-4" role="status">
        <LogoSymbol className="size-control-xl" />
        <Spinner className="size-icon-md text-fg-tertiary" />
        <span className="sr-only">{t("loading")}</span>
      </div>
    </div>
  );
}
