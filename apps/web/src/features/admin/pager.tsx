"use client";

import { Button, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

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

/**
 * The address says which page is shown: one past the end is shown as the last one, and a link copied from there names it.
 * `given` is the page the answer to this address is, null while there is none.
 */
export function useGivenPage(asked: number, given: number | null, set: (change: { page: number }) => void): void {
  useEffect(() => {
    if (given !== null && given !== asked) set({ page: given });
  }, [asked, given, set]);
}

/**
 * Back and on through a long list. The new page is read from its start: the line `top` names (the list's heading or its
 * count) comes into view and takes the focus. `onStep` changes the page from the one in the address, not from the one
 * drawn (`stepped`): two quick presses are two pages. `busy`: the page asked for is on its way, and the button that was
 * pressed says so.
 */
export function Pager({ label, page, pages, top, busy = false, onStep, children }: { label: string; page: number; pages: number; top: string; busy?: boolean; onStep: (step: 1 | -1) => void; children?: ReactNode }) {
  const t = useTranslations("admin.customers");
  const [pressed, setPressed] = useState<{ step: 1 | -1; from: number } | null>(null);
  // A press on the page still drawn; a filter that is read is not the buttons' doing.
  const waiting = busy && pressed?.from === page ? pressed.step : null;
  const go = (step: 1 | -1) => {
    setPressed({ step, from: page });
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
