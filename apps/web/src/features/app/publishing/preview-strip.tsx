"use client";

import { Segmented } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { PublishButton } from "./publish-button";
import type { PreviewView } from "./preview-view";
import { usePublishedDate, usePublishing } from "./publishing-context";

/**
 * "View my page" as the private preview (ADR 0098): while manual publishing is on, a strip at the top switches
 * between the creator's saved changes ("Mit Änderungen") and what visitors see ("Live"). It is dashboard chrome, so
 * black and grey on its own (`data-console="local"`, the paused note's anatomy) over the creator's page; it is page
 * content, not a bar, so it stays in Linkyo's iPhone app too.
 *
 * - The segments reach 44 px on touch screens (the Design screen's `pointer-coarse:h-control-lg`).
 * - The status says only which version this is (text, nothing to press inside the live region).
 * - "Änderungen veröffentlichen" follows it as a sibling, only with changes to publish.
 * - `data-publish-return`: after a publish or a discard took the button away, focus lands on the checked segment.
 */
export function PreviewStrip({ view, onViewChange }: { view: PreviewView; onViewChange: (view: PreviewView) => void }) {
  const t = useTranslations("app.publishing");
  const publishing = usePublishing();
  const date = usePublishedDate(publishing?.publishedAt ?? null);
  if (!publishing?.manual) return null;
  return (
    <div data-console="local" data-publish-return className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-line bg-surface px-4 py-2 text-small text-fg">
      <Segmented<PreviewView>
        size="sm"
        className="pointer-coarse:h-control-lg"
        label={t("preview.choose")}
        value={view}
        onValueChange={onViewChange}
        options={[
          { value: "changes", label: t("preview.changes") },
          { value: "live", label: t("preview.live") },
        ]}
      />
      {/* Centred like the segments above it when it wraps on a phone (logical alignment needs nothing for Arabic). */}
      <p role="status" className="text-center text-balance">
        {view === "live" ? t("preview.liveNote", { date }) : t("preview.changesNote")}
      </p>
      {view === "changes" ? <PublishButton placement="strip" /> : null}
    </div>
  );
}
