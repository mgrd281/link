"use client";

import { PLATFORMS, type Platform } from "@linkyo/blocks";
import type { KitWorkItem } from "@linkyo/blocks/media-kit";
import { tokens } from "@linkyo/tokens";
import { toast } from "@linkyo/ui";
import { LayoutGrid } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";

import { remoteImageProps } from "@/features/directions/shared/dashboard-image";
import { resolveMedia } from "@/features/directions/shared/media";
import { platformName } from "@/features/directions/shared/platforms";

import { ListGroup, ListRow } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import { isolated, KitItemRow, useAnnounceMove } from "./kit-list";
import { useKitChange } from "./status-panel";
import { chosenWork, moveWork, workRefKey } from "./work-choices";

const PLATFORM_IDS: ReadonlySet<string> = new Set(PLATFORMS);

/** Where a piece of work lives, as the kit names it: the platform, the host ("buchan.store"), or a project page here. */
export function useWorkPlace() {
  const t = useTranslations("app.mediaKit.work");
  return (item: KitWorkItem) => {
    if (item.platform === null) return t("project");
    if (item.platform === "vimeo") return "Vimeo";
    return PLATFORM_IDS.has(item.platform) ? platformName(item.platform as Platform) : <bdi dir="ltr">{item.platform}</bdi>;
  };
}

/** A work's picture as the kit crops it (4:5), small: 32 px wide and 40 tall, so the row's hairline still meets the text. */
export function WorkThumb({ item }: { item: KitWorkItem }) {
  const src = resolveMedia(item.image.src);
  const [x = 0.5, y = 0.5] = item.image.focal ?? [];
  return (
    <span className="relative block aspect-portrait w-8 shrink-0 overflow-hidden rounded-sm bg-canvas-muted">
      <Image src={src} alt="" fill sizes={`${String(tokens.spacing["8"])}px`} className="object-cover" style={{ objectPosition: `${String(x * 100)}% ${String(y * 100)}%` }} {...remoteImageProps(src)} />
    </span>
  );
}

/**
 * Selected work (ADR 0095): the pieces the kit shows, in its order (the ⋯ menu moves and removes them), and the way
 * to choose them from the page: videos, a short at a time, projects and cards with a picture, eight at most. The kit
 * refers to the page's blocks and copies nothing, so a title or picture changed on the page changes here too.
 */
export function WorkList({ onChoose }: { onChoose: () => void }) {
  const t = useTranslations("app.mediaKit");
  const tApp = useTranslations("app");
  const { doc, latest, dispatch } = useSite();
  const { kit, change } = useKitChange();
  const place = useWorkPlace();
  const announceMove = useAnnounceMove();
  const shown = chosenWork(doc);
  const stored = kit.work ?? [];

  const remove = (key: string, title: string) => {
    const before = latest();
    change({ work: stored.filter((ref) => workRefKey(ref) !== key) });
    toast({ title: t("work.removed", { name: isolated(title) }), undoable: { before, latestOnly: true }, action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) } });
  };

  return (
    <ListGroup title={t("sections.work")} titleId={NAV_ANCHORS.kitWork} footer={t("work.hint")}>
      {shown.length === 0 ? <li className="px-4 py-3 text-small font-regular text-fg-secondary">{t("work.empty")}</li> : null}
      {shown.map(({ item }, index) => (
        <KitItemRow
          key={item.key}
          data={`work-${item.key}`}
          leading={<WorkThumb item={item} />}
          title={<bdi dir="auto">{item.title}</bdi>}
          subtitle={place(item)}
          menuLabel={tApp("editor.more", { title: item.title })}
          removeLabel={t("work.remove")}
          first={index === 0}
          last={index === shown.length - 1}
          onMove={(delta) => {
            // `moveWork` swaps the tile with its neighbour: it ends at `index + delta`.
            change({ work: moveWork(stored, shown, index, delta) });
            announceMove(item.title, index + delta + 1);
          }}
          onRemove={() => remove(item.key, item.title)}
        />
      ))}
      {/* The count under the words, not beside them: beside them it squeezed "Von meiner Seite auswählen" into four lines. */}
      <ListRow icon={LayoutGrid} title={t("work.choose")} subtitle={shown.length > 0 ? t("work.chosen", { count: shown.length }) : undefined} onClick={onChoose} accessory="none" />
    </ListGroup>
  );
}
