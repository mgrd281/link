"use client";

import { useEffect, useState } from "react";

import { useSignedIn } from "@/features/account/store";

/** What was typed in a pane, by account and part, with the saved value it started from. */
const kept = new Map<string, { saved: string; draft: unknown }>();

/** Exported for its test: the draft of `key`, unless what is saved has changed since it was begun. */
export const keptDraft = {
  get: (key: string, saved: string): unknown => {
    const entry = kept.get(key);
    return entry?.saved === saved ? entry.draft : undefined;
  },
  set: (key: string, saved: string, draft: unknown) => {
    kept.set(key, { saved, draft });
  },
};

/**
 * A draft that a pane saves with a button (the week's hours, the texts). It outlives the pane: somebody who looks at
 * another place first finds it again, still unsaved, with "Speichern" and "Verwerfen" beside it (not after a reload,
 * like the legal notice's, `../drafts.ts`). `saved` is the stored value as text: once it changes, by this save or in
 * another tab, the draft starts over from `start`, in place, so the button that saved keeps the focus.
 */
export function useKeptDraft<T>(name: string, saved: string, start: () => T): [T, (next: T | ((current: T) => T)) => void] {
  const { account } = useSignedIn();
  const key = `${account.id}:${name}`;
  const [value, setValue] = useState(() => ({ saved, draft: (keptDraft.get(key, saved) as T | undefined) ?? start() }));
  if (value.saved !== saved) setValue({ saved, draft: start() });
  useEffect(() => {
    keptDraft.set(key, value.saved, value.draft);
  }, [key, value]);
  const set = (next: T | ((current: T) => T)) =>
    setValue((current) => ({ ...current, draft: typeof next === "function" ? (next as (current: T) => T)(current.draft) : next }));
  return [value.draft, set];
}
