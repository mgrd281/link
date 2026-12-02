"use client";

import { Button, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Link } from "@/i18n/navigation";

import { Panel } from "../screen";
import { handOffFocus, usePublishedDate, usePublishing } from "./publishing-context";

/**
 * "Deine Änderungen sind noch privat" (ADR 0098): the first item of Home's column, and of Page, Arbeiten and Design
 * in Linkyo's iPhone app (where the web's bars are hidden). Shown only while manual publishing is on and the saved
 * page differs from what visitors see. "Vorschau" opens "View my page"; "Änderungen veröffentlichen" opens the
 * publish sheet. The two buttons are equal: stacked and full width on phones, side by side from `sm`.
 */
export function PublishPanel() {
  const t = useTranslations("app.publishing");
  const publishing = usePublishing();
  const date = usePublishedDate(publishing?.publishedAt ?? null);
  const busyId = useId();
  if (!publishing?.manual || !publishing.unpublished) return null;
  const { busy, openSheet } = publishing;
  return (
    <Panel>
      <div className="grid gap-1">
        <h2 className="text-body font-semibold">{t("panel.title")}</h2>
        <p className="text-small font-regular text-fg-secondary">{t("panel.body", { date })}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button asChild variant="tinted" icon={icons.preview}>
          <Link href="/app/preview">{t("panel.preview")}</Link>
        </Button>
        <Button
          ref={handOffFocus}
          variant="primary"
          icon={icons.upload}
          loading={busy}
          aria-disabled={busy ? true : undefined}
          aria-describedby={busy ? busyId : undefined}
          onClick={() => {
            if (!busy) openSheet();
          }}
        >
          {t("buttonLong")}
        </Button>
        {busy ? (
          <span id={busyId} className="sr-only">
            {t("busy")}
          </span>
        ) : null}
      </div>
    </Panel>
  );
}
