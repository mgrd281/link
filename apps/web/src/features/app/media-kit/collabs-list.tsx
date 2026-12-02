"use client";

import type { MediaKitCollab } from "@linkyo/blocks";
import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { toast } from "@linkyo/ui";
import { Import, Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { ListGroup, ListRow } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import type { CollabEditing } from "./collab-sheet";
import { isolated, KitItemRow, newKitId, useKitEntries } from "./kit-list";
import { seedCollabs } from "./seeds";
import { useKitChange } from "./status-panel";

/** The first letter of a name, as a quiet mark at the start of its row (brands have no logos in the kit). */
export function Initial({ name }: { name: string }) {
  // One grapheme, whatever the script: "É", "ب", a flag.
  const first = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name.trim())[Symbol.iterator]().next().value?.segment ?? "";
  return (
    <span aria-hidden className="grid size-control-sm shrink-0 place-items-center rounded-sm bg-tinted text-small font-semibold text-tinted-fg uppercase">
      {first}
    </span>
  );
}

/** "Capsule collection · 2025": what it was and when, as far as the creator said. */
function collabLine(collab: MediaKitCollab) {
  if (collab.work === undefined && collab.year === undefined) return undefined;
  return (
    <>
      {collab.work === undefined ? null : <bdi dir="auto">{collab.work}</bdi>}
      {collab.work !== undefined && collab.year !== undefined ? " · " : null}
      {collab.year === undefined ? null : <span className="tabular-nums">{collab.year}</span>}
    </>
  );
}

/**
 * Past collaborations (ADR 0095): a row per brand or partner, in the creator's order (the ⋯ menu moves and
 * removes), a new one, and the partners the page already names (its brands blocks, its projects' clients, never a
 * confidential one) in one step. The footer asks to name only partners the creator may name.
 */
export function CollabsList({ onEdit }: { onEdit: (editing: CollabEditing) => void }) {
  const t = useTranslations("app.mediaKit");
  const tApp = useTranslations("app");
  const { doc, latest, dispatch } = useSite();
  const { change } = useKitChange();
  const { entries, move, remove } = useKitEntries("collabs");
  const room = entries.length < MEDIA_KIT_LIMITS.collabs;

  const take = () => {
    const taken = seedCollabs(doc, () => newKitId("collab"));
    if (taken.length === 0) {
      toast({ title: t("collabs.nothingToTake") });
      return;
    }
    const before = latest();
    change({ collabs: [...entries, ...taken] });
    toast({
      title: t("collabs.taken", { count: taken.length }),
      tone: "success",
      undoable: { before, latestOnly: true },
      action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) },
    });
  };

  return (
    <ListGroup title={t("sections.collabs")} titleId={NAV_ANCHORS.kitCollabs} footer={t("collabs.footer")}>
      {entries.length === 0 ? <li className="px-4 py-3 text-small font-regular text-fg-secondary">{t("collabs.empty")}</li> : null}
      {entries.map((collab, index) => (
        <KitItemRow
          key={collab.id}
          data={`collab-${collab.id}`}
          leading={<Initial name={collab.brand} />}
          title={<bdi dir="auto">{collab.brand}</bdi>}
          subtitle={collabLine(collab)}
          menuLabel={tApp("editor.more", { title: collab.brand })}
          removeLabel={t("collabs.remove")}
          first={index === 0}
          last={index === entries.length - 1}
          onEdit={() => onEdit({ kind: "edit", id: collab.id })}
          onMove={(delta) => move(index, delta, collab.brand)}
          onRemove={() => remove(collab, t("collabs.removed", { name: isolated(collab.brand) }))}
        />
      ))}
      {room ? <ListRow icon={Plus} title={t("collabs.add")} onClick={() => onEdit({ kind: "create" })} accessory="none" /> : null}
      {room ? <ListRow icon={Import} title={t("collabs.take")} onClick={take} accessory="none" /> : null}
    </ListGroup>
  );
}
