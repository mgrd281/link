"use client";

import { cn, Icon, icons, todoIcon } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { ListGroup, ListRow } from "../list";
import { NAV_ANCHORS } from "../routes";

import { KIT_PARTS, PART_ANCHORS, type KitPart } from "./parts-done";
import { KitStateBadge } from "./status-panel";

/** Done or still open, in words and in shape (a tick, an empty circle), never in colour alone. */
function PartState({ done }: { done: boolean }) {
  const t = useTranslations("app.mediaKit.checklist");
  return (
    <span className="inline-flex items-center gap-2">
      {t(done ? "done" : "todo")}
      <Icon icon={done ? icons.success : todoIcon} size="sm" className={cn("shrink-0", done ? "text-success-strong" : "text-fg-tertiary")} />
    </span>
  );
}

/**
 * The media kit at a glance on phones (ADR 0095, D5), where the section panel of a laptop has no room: the same eight
 * parts in the same order, the status with its state and each other part done or still open. A row leads to its part's
 * heading (`onOpen`); a part folded away because it was done opens first.
 */
export function KitOverview({ done, hidden, onOpen }: { done: Readonly<Record<KitPart, boolean>>; hidden: boolean; onOpen: (anchor: string, part?: KitPart) => void }) {
  const t = useTranslations("app.mediaKit");
  return (
    <ListGroup title={t("overview.title")} titleId="kit-overview" className="lg:hidden">
      <ListRow title={t("sections.status")} value={<KitStateBadge hidden={hidden} />} onClick={() => onOpen(NAV_ANCHORS.kitStatus)} />
      {KIT_PARTS.map((part) => (
        <ListRow key={part} title={t(`sections.${part}`)} value={<PartState done={done[part]} />} onClick={() => onOpen(PART_ANCHORS[part], part)} />
      ))}
    </ListGroup>
  );
}
