"use client";

import { Button, cn, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Link } from "@/i18n/navigation";

import { Panel } from "../screen";
import { handOffFocus, usePublishedDate, usePublishing } from "./publishing-context";
import { usePublishBlock } from "./save-block";

/**
 * "Deine Änderungen sind noch privat" (ADR 0098): the first item of Home, Page, Arbeiten and Design in Linkyo's
 * iPhone app, where the web's bars are hidden (in the browser Home has its notice instead, ADR 0135). Shown only while manual publishing is on and the saved
 * page differs from what visitors see. "Vorschau" opens "View my page"; "Änderungen veröffentlichen" opens the
 * publish sheet. The two buttons are equal: stacked and full width on phones, side by side once the panel has the room. While nothing
 * can be published (a failed save, a page too large, an unsaved legal notice: `usePublishBlock`) the publish button
 * is `aria-disabled` and the reason stands under the buttons.
 */
export function PublishPanel() {
  const t = useTranslations("app.publishing");
  const tSave = useTranslations("app.save");
  const publishing = usePublishing();
  const block = usePublishBlock();
  const date = usePublishedDate(publishing?.publishedAt ?? null);
  const busyId = useId();
  const reasonId = useId();
  if (!publishing?.manual || !publishing.unpublished) return null;
  const { busy, openSheet } = publishing;
  const blocked = busy || block !== null;
  return (
    <Panel>
      <div className="grid gap-1">
        <h2 className="text-body font-semibold">{t("panel.title")}</h2>
        <p className="text-small text-fg-secondary">{t("panel.body", { date })}</p>
      </div>
      <div className="@container">
        <div className="grid grid-cols-1 gap-2 @creator:grid-cols-2">
          <Button asChild variant="tinted" icon={icons.preview}>
            <Link href="/app/preview">{t("panel.preview")}</Link>
          </Button>
          <Button
            ref={handOffFocus}
            variant="primary"
            icon={icons.upload}
            loading={busy}
            aria-disabled={blocked ? true : undefined}
            aria-describedby={busy ? busyId : block ? reasonId : undefined}
            onClick={() => {
              if (!blocked) openSheet();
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
      </div>
      {block ? (
        <p id={reasonId} className={cn("text-small", block === "unsavedLegal" ? "text-fg-secondary" : "text-danger-strong")}>
          {tSave(block)}
        </p>
      ) : null}
    </Panel>
  );
}
