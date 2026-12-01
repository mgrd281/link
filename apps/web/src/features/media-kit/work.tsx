import { PLATFORMS, type Platform } from "@linkyo/blocks";
import type { KitWorkItem } from "@linkyo/blocks/media-kit";
import { cn, Icon } from "@linkyo/ui";
import { ArrowUpRight } from "lucide-react";

import { deskZoom, pageSide } from "@/features/directions/poster/styles";
import { MediaImage, mediaSizes, platformName } from "@/features/directions/shared/creator-kit";
import { deskRow } from "@/features/directions/shared/platforms";

import { gridColumns } from "./view";

const PLATFORM_IDS: ReadonlySet<string> = new Set(PLATFORMS);

/** Where a piece of work lives, as a brand reads it: the platform's name, else the host ("buchan.store"). */
function placeName(platform: string): { text: string; host: boolean } {
  if (platform === "vimeo") return { text: "Vimeo", host: false };
  return PLATFORM_IDS.has(platform) ? { text: platformName(platform as Platform), host: false } : { text: platform, host: true };
}

/**
 * Selected work (ADR 0095): up to eight 4:5 tiles, each a link out to the work itself, never embedded (the kit
 * loads nothing from elsewhere). The title names the link (the picture says nothing of its own, `alt=""`), then
 * where it lives. Two across on a phone, three from layout.prose (two when there are exactly four), four from
 * layout.work and on paper.
 */
export function KitWork({ work }: { work: readonly KitWorkItem[] }) {
  return (
    <ul className={cn("grid min-w-0 gap-x-3 gap-y-6 @work:gap-x-6 @work:gap-y-8 print:gap-x-4 print:gap-y-3", gridColumns(work.length, "work"))}>
      {work.map((item) => {
        const place = item.platform ? placeName(item.platform) : null;
        return (
          <li key={item.key} className="min-w-0 print:break-inside-avoid">
            <a href={item.href} className="group grid gap-2 rounded-creator-card focus-visible:focus-ring print:gap-1">
              {/* Square on paper: the same pictures in less height, so a full kit stays on three pages. */}
              <span className="relative block aspect-portrait overflow-hidden rounded-creator-card bg-creator-surface-2 print:aspect-square">
                <MediaImage src={item.image.src} focal={item.image.focal} alt="" className={deskZoom} sizes={deskRow(4, "6", mediaSizes.half)} />
              </span>
              <span className="grid gap-0.5">
                <span dir="auto" className={cn(pageSide, "text-small leading-snug font-semibold break-words print:text-caption")}>
                  {item.title}
                </span>
                {place ? (
                  <span className="flex min-w-0 items-center gap-1 text-caption text-creator-fg-muted">
                    {place.host ? (
                      <bdi dir="ltr" className="min-w-0 truncate">
                        {place.text}
                      </bdi>
                    ) : (
                      <span className="min-w-0 truncate">{place.text}</span>
                    )}
                    <Icon icon={ArrowUpRight} size="sm" className="shrink-0 print:hidden" />
                  </span>
                ) : null}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
