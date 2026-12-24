"use client";

import { toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { isShortcutsKey } from "./keys";

/*
 * A sheet in a file of its own, on a screen whose buttons used to open it at once (ADR 0137). Its screen fetches the file as
 * soon as the page stands and the browser has nothing to do (`useSheetAhead`), so a press finds it there, offline too.
 * A press before that waits for the file, and
 * - whoever does something else meanwhile (presses another control, writes in a field, asks for the list of shortcuts)
 *   goes on with that: a sheet that comes late never opens over another one, and never takes the rest of a sentence.
 *   Escape takes the press back, as it closes the sheet once it is there;
 * - a file that does not come is said in a toast, and the next press asks for it again. The screen stays, with
 *   everything on it that is not saved yet: the view "Diese Ansicht ließ sich nicht laden" could only load it anew.
 */

export interface SheetFile<M> {
  subscribe: (listener: () => void) => () => void;
  /** What the file has, once it is there. */
  get: () => M | null;
  /** Whether it is there now. One question at a time; after a refusal the next caller asks again. */
  load: () => Promise<boolean>;
}

export function sheetFile<M>(fetchFile: () => Promise<M>): SheetFile<M> {
  let here: M | null = null;
  let coming: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => here,
    load: () =>
      (coming ??= fetchFile().then(
        (found) => {
          here = found;
          for (const listener of listeners) listener();
          return true;
        },
        (error: unknown) => {
          coming = null;
          // Nobody sees a failure that is taken here: the layout's island reports it (features/errors/client-error).
          dispatchEvent(new ErrorEvent("linkyo:crash", { error }));
          return false;
        },
      )),
  };
}

const FIELD = "input, textarea, select, [contenteditable]";
const CONTROL = `a, button, label, summary, [role=menuitem], [role=option], ${FIELD}`;
const on = (event: Event, what: string) => event.target instanceof Element && event.target.closest(what) !== null;
/** The focus only goes back to where it was (the ⌘K palette that asked for the sheet closes): nobody went on to write. */
const comesBack = (event: Event) => event.type === "focusin" && (event as FocusEvent).relatedTarget === null && !on(event, "[role=dialog]");

/** The file of a sheet that is `wanted`; null until it is there. `giveUp`: the sheet is not wanted any more. */
export function useSheetFile<M>(file: SheetFile<M>, wanted: boolean, giveUp: () => void): M | null {
  const t = useTranslations("app.invite.sheet.errors");
  const here = useSyncExternalStore(file.subscribe, file.get, () => null);
  const waiting = wanted && here === null;
  const leave = useEffectEvent(giveUp);
  const refused = useEffectEvent(() => {
    toast({ title: t("serverError"), tone: "danger" });
    giveUp();
  });
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    void file.load().then((came) => {
      if (current && !came) refused();
    });
    // The press that asked for the sheet is over: a click from now on is another one (the same button again asks again).
    const away = new AbortController();
    const listen = (type: "click" | "input" | "focusin", what: string) => {
      const other = (event: Event) => {
        if (on(event, what) && !comesBack(event)) leave();
      };
      document.addEventListener(type, other, { capture: true, signal: away.signal });
    };
    listen("click", CONTROL);
    listen("input", FIELD);
    listen("focusin", FIELD);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" || isShortcutsKey(event)) leave();
    };
    document.addEventListener("keydown", key, { capture: true, signal: away.signal });
    return () => {
      current = false;
      away.abort();
    };
  }, [waiting, file]);
  return here;
}

/** Fetches the file before anybody presses: after the page's own load, when the browser is idle, and not where somebody saves data. */
export function useSheetAhead(file: SheetFile<unknown>, ahead = true): void {
  useEffect(() => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (!ahead || connection?.saveData) return;
    const fetchFile = () => void file.load();
    // Safari has no idle callback.
    const idle = typeof window.requestIdleCallback === "function";
    let turn = 0;
    const wait = () => {
      turn = idle ? window.requestIdleCallback(fetchFile) : window.setTimeout(fetchFile, 2_000);
    };
    if (document.readyState === "complete") wait();
    else window.addEventListener("load", wait, { once: true });
    return () => {
      window.removeEventListener("load", wait);
      if (idle) window.cancelIdleCallback(turn);
      else window.clearTimeout(turn);
    };
  }, [file, ahead]);
}
