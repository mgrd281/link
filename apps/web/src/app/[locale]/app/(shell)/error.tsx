"use client";

import { Button, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { again } from "@/features/errors/again";

/**
 * A screen in the dashboard failed to render. Only that screen is replaced: the sidebar and the tab
 * bar stay, so every other place is still one tap away, and saved work is untouched.
 */
export default function ShellError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("app.crash");
  // The boundary keeps the error to itself: hand it to the layout's island (features/errors/client-error).
  useEffect(() => {
    dispatchEvent(new ErrorEvent("linkyo:crash", { error }));
  }, [error]);
  return (
    <div className="mx-auto grid max-w-prose justify-items-center gap-4 px-4 pt-16 pb-10 text-center">
      <span className="grid size-control-xl place-items-center rounded-full bg-danger-subtle text-danger-strong">
        <Icon icon={icons.error} size="lg" />
      </span>
      <div className="grid gap-1">
        <h1 className="text-title text-balance">{t("title")}</h1>
        <p className="text-small text-fg-secondary">{t("body")}</p>
      </div>
      <Button variant="primary" onClick={() => again(error, reset)}>
        {t("retry")}
      </Button>
    </div>
  );
}
