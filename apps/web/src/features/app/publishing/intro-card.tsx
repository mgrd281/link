"use client";

import { Button, IconButton, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Panel } from "../screen";
import { handOffFocus } from "./publishing-context";

/**
 * The card of Home's offer (ADR 0098), without what it does: "Änderungen erst zeigen, wenn sie fertig sind", the text,
 * "Einschalten" and the X. publishing-intro.tsx gives it its handlers. Without them (`onTurnOn` absent) it is the
 * placeholder Home shows while that chunk loads: the same card, so nothing below moves when the real one arrives,
 * with both buttons `aria-disabled` for that moment.
 */
export function IntroCard({ onTurnOn, onDismiss, turning = false, busy = false }: { onTurnOn?: () => void; onDismiss?: () => void; turning?: boolean; busy?: boolean }) {
  const t = useTranslations("app.publishing");
  const titleId = useId();
  const loading = onTurnOn === undefined;
  return (
    <Panel>
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-1">
          <h2 id={titleId} className="text-body font-semibold">
            {t("intro.title")}
          </h2>
          <p className="text-small font-regular text-fg-secondary">{t("intro.body")}</p>
        </div>
        {/* 32 px to look at; on touch screens a 48 px target (the kit's small button reaches only 36 px). */}
        <IconButton
          ref={handOffFocus}
          variant="ghost"
          size="sm"
          icon={icons.close}
          label={t("intro.dismiss")}
          className="-me-1 -mt-1 rounded-full pointer-coarse:before:-inset-2"
          aria-disabled={loading ? true : undefined}
          onClick={onDismiss}
        />
      </div>
      <Button
        ref={handOffFocus}
        variant="tinted"
        icon={icons.live}
        className="justify-self-start"
        loading={turning}
        aria-disabled={busy || loading ? true : undefined}
        aria-describedby={titleId}
        onClick={onTurnOn}
      >
        {t("intro.on")}
      </Button>
    </Panel>
  );
}
