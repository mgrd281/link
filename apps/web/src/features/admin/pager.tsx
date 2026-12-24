"use client";

import { Button, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, type ReactNode } from "react";

import { useRefresh } from "./customers/gate";
import { PAGE_SIZE } from "./format";

/** The page after a press: from where the address stands (it may name one the list no longer has), never past its ends. */
export const stepped = (page: number, step: 1 | -1, pages: number): number => Math.max(0, Math.min(pages - 1, Math.min(page, pages - 1) + step));

/**
 * Sends the focus to a line that stays (`tabIndex={-1}`: a list's heading or its count): for a pressed control that is
 * gone or out of use a moment later, which would drop the focus to the start of the page. `show` also brings it to the
 * top of the window, below what sticks there (its own `scroll-mt-*` counts).
 */
export function focusLine(id: string, show = false): void {
  const line = document.getElementById(id);
  line?.focus({ preventScroll: true });
  if (show) line?.scrollIntoView({ block: "start" });
}

/** `focusLine` after a change that may have taken the pressed control away with its row; whoever moved on is left alone. */
export function focusIfLost(id: string): void {
  requestAnimationFrame(() => {
    if (document.activeElement === null || document.activeElement === document.body) focusLine(id);
  });
}

/** A page of a list as the database gives it (customers/queries.ts), or null while there is none. */
interface Given {
  value: { page: number; total: number } | null;
  busy: boolean;
  turning: boolean;
  failed: boolean;
}

/**
 * The pages of a list the database gives one at a time, for `Pager`; `asked` is the page in the address.
 *
 * The address says which page is shown: one past the end is shown as the last one, and a link copied from there names it.
 * A press steps from the page in the address, for two quick presses are two pages; only where that one could not be read
 * does it step from the one still drawn, and asks for the failed one again where it leads there. So no page is skipped.
 */
export function useGivenPages(asked: number, { value, busy, turning, failed }: Given, set: (change: { page: number } | ((now: { page: number }) => { page: number })) => void) {
  const { busy: again, refresh } = useRefresh();
  const given = value === null || busy || failed ? null : value.page;
  useEffect(() => {
    if (given !== null && given !== asked) set({ page: given });
  }, [asked, given, set]);
  const page = value?.page ?? 0;
  const pages = Math.max(1, Math.ceil((value?.total ?? 0) / PAGE_SIZE));
  const onStep = (step: 1 | -1) => {
    const next = stepped(page, step, pages);
    if (!failed || page === asked) set((now) => ({ page: stepped(now.page, step, pages) }));
    else if (next === asked) void refresh();
    else set({ page: next });
  };
  return { page, pages, coming: turning || again ? asked : page, onStep };
}

/**
 * Back and on through a long list. The new page is read from its start: the line `top` names (the list's heading or its
 * count) comes into view and takes the focus. `onStep` changes the page from the one in the address, not from the one
 * drawn (`stepped`): two quick presses are two pages. `coming`: the page that is on its way, and the button that leads
 * there says so.
 */
export function Pager({ label, page, pages, top, coming = page, onStep, children }: { label: string; page: number; pages: number; top: string; coming?: number; onStep: (step: 1 | -1) => void; children?: ReactNode }) {
  const t = useTranslations("admin.customers");
  const waiting = Math.sign(coming - page);
  const go = (step: 1 | -1) => {
    onStep(step);
    focusLine(top, true);
  };
  return (
    <nav aria-label={label} className="flex w-full flex-wrap items-center justify-between gap-3">
      <Button icon={icons.previous} disabled={page === 0 || waiting === 1} loading={waiting === -1} onClick={() => go(-1)}>
        {t("previous")}
      </Button>
      <span className="text-small text-fg-secondary tabular-nums">{children ?? t("page", { page: page + 1, pages })}</span>
      <Button disabled={page >= pages - 1 || waiting === -1} loading={waiting === 1} onClick={() => go(1)} trailing={<Icon icon={icons.next} size="sm" />}>
        {t("next")}
      </Button>
    </nav>
  );
}
