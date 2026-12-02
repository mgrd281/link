"use client";

import type { MediaKitReach } from "@linkyo/blocks";
import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { cn, IconButton, icons, Menu, toast } from "@linkyo/ui";
import { ArrowDown, ArrowUp, Import, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef } from "react";

import { PlatformGlyph, platformName } from "@/features/directions/shared/platforms";
import { compact, kitDate } from "@/features/media-kit/format";
import type { Locale } from "@/i18n/routing";

import { ListGroup, ListRow } from "../list";
import { NAV_ANCHORS } from "../routes";
import { useSite } from "../site-context";

import { focusAfterRemoval, isolated, useAnnounceMove } from "./kit-list";
import { seedReach } from "./seeds";
import { KIT_REACH_ADD, kitRowId, useKitChange } from "./status-panel";

/** A new account's id in the kit: unique on the page, short (`kitId`: 1–64 characters). */
let counter = 0;
export const newReachId = (): string => `reach-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Which account a sheet edits: a new one, or one of the kit's by id. */
export type ReachEditing = { kind: "create" } | { kind: "edit"; id: string };

/**
 * "@mila.aurel (Instagram)", isolated: one handle often stands on several platforms ("Take accounts from my page"
 * gives exactly that), so the platform tells the rows' menus and toasts apart, and the name reads left to right as one
 * piece inside an Arabic sentence.
 */
export const accountName = (account: MediaKitReach): string => isolated(`${account.handle} (${platformName(account.platform)})`);

/** "Instagram · Followers · BUCHAN": where the account is, what it counts, and the group it stands for. */
function useAccountLine() {
  const t = useTranslations("app.mediaKit.reach");
  return (account: MediaKitReach) => [platformName(account.platform), t(`metrics.${account.metric}`), account.group].filter(Boolean).join(" · ");
}

/**
 * One account: the platform's glyph, the handle (left to right in every language), what it counts, and its number
 * as the dashboard writes it ("83.1K"), or that it has none yet. A tap edits it; the ⋯ menu moves and removes it.
 * The edit button stretches over the row, so the whole row answers a tap but the menu.
 */
function AccountRow({ account, first, last, onEdit, onMove, onRemove }: { account: MediaKitReach; first: boolean; last: boolean; onEdit: () => void; onMove: (delta: -1 | 1) => void; onRemove: () => void }) {
  const t = useTranslations("app");
  const tUnits = useTranslations("mediaKit.units");
  const locale = useLocale() as Locale;
  const line = useAccountLine();
  const row = useRef<HTMLLIElement>(null);
  return (
    <li
      ref={row}
      data-kit-account={account.id}
      className="group relative flex min-h-control-lg items-center gap-2 pe-2 not-first:before:absolute not-first:before:start-16 not-first:before:end-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line lg:pointer-fine:min-h-touch-target"
    >
      <button
        type="button"
        id={kitRowId(account.id)}
        onClick={onEdit}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-4 py-2 ps-4 text-start outline-none",
          "after:absolute after:inset-0 after:transition-colors after:duration-micro group-hover:after:bg-hover active:after:bg-pressed focus-visible:after:focus-field",
        )}
      >
        <span className="grid size-control-sm shrink-0 place-items-center rounded-sm bg-tinted text-tinted-fg">
          <PlatformGlyph platform={account.platform} size="sm" />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate text-body leading-snug">
            <bdi dir="ltr">{account.handle}</bdi>
          </span>
          {/* In the dashboard's own direction: "المتابعون · Instagram" reads from the right in Arabic. */}
          <span className="truncate text-small font-regular text-fg-secondary">{line(account)}</span>
        </span>
        <span className={cn("shrink-0 text-small tabular-nums", account.value === undefined ? "text-fg-tertiary" : "font-semibold text-fg")}>
          {account.value === undefined ? (
            <>
              <span aria-hidden>–</span>
              <span className="sr-only">{t("mediaKit.reach.noValue")}</span>
            </>
          ) : (
            // Isolated, in its own direction: "128.4 ألف" keeps its unit after the number in Arabic, as the kit does.
            <bdi>{compact(account.value, locale, tUnits("thousands"))}</bdi>
          )}
        </span>
      </button>
      <Menu
        trigger={<IconButton icon={icons.more} label={t("editor.more", { title: accountName(account) })} className="layer-raised" />}
        items={[
          { label: t("editor.edit"), icon: Pencil, onSelect: onEdit },
          ...(first ? [] : [{ label: t("editor.moveUp"), icon: ArrowUp, onSelect: () => onMove(-1) }]),
          ...(last ? [] : [{ label: t("editor.moveDown"), icon: ArrowDown, onSelect: () => onMove(1) }]),
          {
            label: t("mediaKit.reach.remove"),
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

/** Takes an account out of the kit, as one undo step, with a toast that puts it back. */
export function useRemoveAccount() {
  const t = useTranslations("app");
  const { latest, dispatch } = useSite();
  const { kit, change } = useKitChange();
  return (account: MediaKitReach) => {
    const before = latest();
    change({ reach: (kit.reach ?? []).filter((candidate) => candidate.id !== account.id) });
    toast({
      title: t("mediaKit.reach.removed", { name: accountName(account) }),
      undoable: { before, latestOnly: true },
      action: { label: t("undo"), onAction: () => dispatch({ type: "undo" }) },
    });
  };
}

/**
 * The kit's reach (ADR 0095): the creator's accounts with their numbers, each a row; adding one, taking the
 * page's own social profiles (never with a number), and "Update numbers" for all of them at once. The date
 * under the group is the day a number last changed. Every change is one undo step.
 */
export function ReachList({ onEdit, onUpdate }: { onEdit: (editing: ReachEditing) => void; onUpdate: () => void }) {
  const t = useTranslations("app.mediaKit");
  const tApp = useTranslations("app");
  const locale = useLocale() as Locale;
  const { doc, latest, dispatch } = useSite();
  const { kit, change } = useKitChange();
  const remove = useRemoveAccount();
  const announceMove = useAnnounceMove();
  const accounts = kit.reach ?? [];
  const date = kit.reachAsOf ? kitDate(kit.reachAsOf, locale, "long") : null;

  const move = (index: number, delta: -1 | 1) => {
    const next = [...accounts];
    const [account] = next.splice(index, 1);
    if (!account) return;
    next.splice(index + delta, 0, account);
    change({ reach: next });
    // Named as its ⋯ button names it: the handle and the platform.
    announceMove(`${account.handle} (${platformName(account.platform)})`, index + delta + 1);
  };

  const take = () => {
    const taken = seedReach(doc, newReachId);
    if (taken.length === 0) {
      toast({ title: t("reach.nothingToTake") });
      return;
    }
    const before = latest();
    change({ reach: [...accounts, ...taken] });
    toast({
      title: t("reach.taken", { count: taken.length }),
      tone: "success",
      undoable: { before, latestOnly: true },
      action: { label: tApp("undo"), onAction: () => dispatch({ type: "undo" }) },
    });
  };

  return (
    <ListGroup title={t("sections.reach")} titleId={NAV_ANCHORS.kitReach} footer={date ? t("reach.footer", { date }) : t("reach.footerUndated")}>
      {accounts.length === 0 ? (
        <li className="px-4 py-3 text-small font-regular text-fg-secondary">{t("reach.empty")}</li>
      ) : (
        accounts.map((account, index) => (
          <AccountRow
            key={account.id}
            account={account}
            first={index === 0}
            last={index === accounts.length - 1}
            onEdit={() => onEdit({ kind: "edit", id: account.id })}
            onMove={(delta) => move(index, delta)}
            onRemove={() => remove(account)}
          />
        ))
      )}
      {accounts.length < MEDIA_KIT_LIMITS.reach ? <ListRow id={KIT_REACH_ADD} icon={Plus} title={t("reach.add")} onClick={() => onEdit({ kind: "create" })} accessory="none" /> : null}
      {accounts.length < MEDIA_KIT_LIMITS.reach ? <ListRow icon={Import} title={t("reach.suggest")} onClick={take} accessory="none" /> : null}
      {accounts.length > 0 ? <ListRow icon={RefreshCw} title={t("reach.update")} onClick={onUpdate} accessory="none" /> : null}
    </ListGroup>
  );
}
