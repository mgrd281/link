"use client";

import type { MediaKit } from "@linkyo/blocks";
import { cn, IconButton, icons, Menu, toast } from "@linkyo/ui";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, type ReactNode } from "react";

import { useSite } from "../site-context";

import { useKitChange } from "./status-panel";

/*
 * The rows of the kit's lists (collaborations, work, services; ADR 0095), as the reach's: the whole row edits the
 * entry, its ⋯ menu moves and removes it. Every change is one undo step; a removal says so with Undo.
 */

/** A new entry's id in the kit: unique on the page, short (`kitId`: 1–64 characters). */
let counter = 0;
export const newKitId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** First-strong isolates: a name keeps its own direction inside a sentence of the other ("أُزيل ACID"). */
export const isolated = (name: string): string => `⁨${name}⁩`;

/**
 * The ⋯ menu's button goes away with its row, so focus moves on, as in the page editor: to the next row's button,
 * else the previous row's, else the group's heading (a `ListGroup` heading with an id takes focus: tabIndex -1).
 * Found before the row is gone, focused once it is (Radix's own close focus finds no trigger and leaves it there).
 */
export function focusAfterRemoval(row: HTMLElement | null): void {
  const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
  const heading = row?.closest("section")?.querySelector<HTMLElement>("h2[tabindex], h3[tabindex]") ?? null;
  const target = neighbour?.querySelector<HTMLElement>("button, a[href]") ?? heading;
  requestAnimationFrame(() => (target?.isConnected ? target : heading)?.focus());
}

/**
 * The anatomy of a kit row's button (accounts, collaborations, work, services): what leads it, its words, and a value
 * at the end. On a narrow row (under `preview-compact`, 320 px: a 320 px phone) the value moves under the words
 * instead of squeezing them, so a handle or a title is never cut off or broken inside a word ("@mila.aure|l").
 * The row (`li`) is the container the parts ask.
 */
export const kitRow = {
  item: "@container group relative flex min-h-control-lg items-center gap-2 pe-2 not-first:before:absolute not-first:before:start-16 not-first:before:end-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line lg:pointer-fine:min-h-touch-target",
  body: (value: boolean) => cn("grid min-w-0 flex-1 items-center gap-x-4 gap-y-0.5 py-2 ps-4 text-start", value ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-[auto_minmax(0,1fr)]"),
  leading: "grid @max-preview-compact:row-span-2",
  value: "@max-preview-compact:col-start-2 @max-preview-compact:row-start-2 @max-preview-compact:justify-self-start",
};

/**
 * One entry: what leads it (a tile, a picture), its title, a line under it and a value at its end. A tap (`onEdit`)
 * opens it; without `onEdit` the row only carries its menu. The button stretches over the row, so the whole row
 * answers a tap but the menu. The title is never cut off; the line under it, a service's details, stops after two
 * lines.
 */
export function KitItemRow({
  id,
  data,
  leading,
  title,
  subtitle,
  value,
  menuLabel,
  editLabel,
  removeLabel,
  first,
  last,
  onEdit,
  onMove,
  onRemove,
}: {
  /** The row's control's id, so a message elsewhere can lead to it. */
  id?: string | undefined;
  /** The row's test hook (`data-kit-item`). */
  data: string;
  leading: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  /** The ⋯ button's name: "More for {title}". */
  menuLabel: string;
  editLabel?: string | undefined;
  removeLabel: string;
  first: boolean;
  last: boolean;
  onEdit?: (() => void) | undefined;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("app.editor");
  const row = useRef<HTMLLIElement>(null);
  const content = (
    <>
      <span className={kitRow.leading}>{leading}</span>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-body leading-snug text-pretty wrap-anywhere">{title}</span>
        {subtitle ? <span className="line-clamp-2 text-small font-regular text-fg-secondary wrap-anywhere">{subtitle}</span> : null}
      </span>
      {value ? <span className={cn("text-small text-fg-secondary", kitRow.value)}>{value}</span> : null}
    </>
  );
  return (
    <li
      ref={row}
      data-kit-item={data}
      className={kitRow.item}
    >
      {onEdit ? (
        <button
          type="button"
          id={id}
          onClick={onEdit}
          className={cn(
            kitRow.body(Boolean(value)),
            "outline-none after:absolute after:inset-0 after:transition-colors after:duration-micro group-hover:after:bg-hover active:after:bg-pressed focus-visible:after:focus-field",
          )}
        >
          {content}
        </button>
      ) : (
        <div className={kitRow.body(Boolean(value))}>{content}</div>
      )}
      <Menu
        trigger={<IconButton icon={icons.more} label={menuLabel} className="layer-raised" />}
        items={[
          ...(onEdit ? [{ label: editLabel ?? t("edit"), icon: Pencil, onSelect: onEdit }] : []),
          ...(first ? [] : [{ label: t("moveUp"), icon: ArrowUp, onSelect: () => onMove(-1) }]),
          ...(last ? [] : [{ label: t("moveDown"), icon: ArrowDown, onSelect: () => onMove(1) }]),
          {
            label: removeLabel,
            icon: Trash2,
            destructive: true,
            onSelect: () => {
              focusAfterRemoval(row.current);
              onRemove();
            },
          },
        ]}
      />
    </li>
  );
}

/** The list with this entry in it: in its place when it is there, else at the end. */
export function withEntry<T extends { id: string }>(entries: readonly T[], entry: T): T[] {
  return entries.some((candidate) => candidate.id === entry.id) ? entries.map((candidate) => (candidate.id === entry.id ? entry : candidate)) : [...entries, entry];
}

/** The kit's lists of entries with an id. */
type IdList = "collabs" | "offers";
type Entry<K extends IdList> = NonNullable<MediaKit[K]>[number];

/** Says a move out loud, in the page editor's words ("Dünenwerk moved to position 2."): the order changes silently. */
export function useAnnounceMove() {
  const tDash = useTranslations("dashboard");
  const { announce } = useSite();
  return (name: string, position: number) => announce(tDash("reorderAnnounce", { title: isolated(name), position }));
}

/**
 * A list of the kit's entries (`collabs`, `offers`) as one undo step per change: the entries, saving one (new ones
 * join at the end), moving one by one place (said to screen readers), and removing one with a toast that puts it
 * back.
 */
export function useKitEntries<K extends IdList>(key: K) {
  const tApp = useTranslations("app");
  const { latest, dispatch } = useSite();
  const announceMove = useAnnounceMove();
  const { kit, change } = useKitChange();
  const entries = (kit[key] ?? []) as Entry<K>[];
  const write = (next: Entry<K>[]) => change({ [key]: next });
  return {
    entries,
    save: (entry: Entry<K>) => write(withEntry(entries, entry)),
    move: (index: number, delta: -1 | 1, name: string) => {
      const next = [...entries];
      const [entry] = next.splice(index, 1);
      if (!entry) return;
      next.splice(index + delta, 0, entry);
      write(next);
      announceMove(name, index + delta + 1);
    },
    remove: (entry: Entry<K>, said: string) => {
      const before = latest();
      write(entries.filter((candidate) => candidate.id !== entry.id));
      toast({ title: said, undoable: { before, latestOnly: true }, action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) } });
    },
  };
}
