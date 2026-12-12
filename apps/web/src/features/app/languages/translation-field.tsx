"use client";

import type { PageLanguage } from "@linkyo/blocks/translations";
import { useEffect, useId, useRef, useState } from "react";

import { TextArea, TextInput } from "../form";

/** From this maximum on a text gets a text area (a bio, a description); shorter ones a single line. */
export const AREA_FROM = 140;

/**
 * One translation (ADR 0124): the field writes to the page only when it is left (blur, Enter in a single line, or
 * the screen going away), so a field is one step in the history however much was typed, and a field only visited is
 * none. While it is not being edited it shows what is stored, so an undo shows at once. Its text runs in the
 * language it is written in (`lang`, `dir`), whatever the dashboard's language; `describedBy` names the original.
 */
export function TranslationField({
  label,
  stored,
  max,
  language,
  describedBy,
  onCommit,
}: {
  label: string;
  stored: string;
  max: number;
  language: PageLanguage;
  describedBy: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  // The newest draft and commit for the clean-up when the screen goes away mid-edit.
  const pending = useRef<{ draft: string | null; stored: string; commit: (value: string) => void }>({ draft, stored, commit: onCommit });
  useEffect(() => {
    pending.current = { draft, stored, commit: onCommit };
  });
  useEffect(
    () => () => {
      const { draft: left, stored: before, commit } = pending.current;
      if (left !== null && left.trim() !== before) commit(left);
    },
    [],
  );

  const value = draft ?? stored;
  const leave = () => {
    if (draft !== null && draft.trim() !== stored) onCommit(draft);
    setDraft(null);
  };
  const shared = {
    label,
    value,
    onValue: setDraft,
    onFocus: () => setDraft(stored),
    onBlur: leave,
    lang: language,
    dir: language === "ar" ? "rtl" : "ltr",
    "aria-describedby": describedBy,
    "data-translation": "",
  } as const;
  return max >= AREA_FROM ? (
    <TextArea {...shared} max={max} rows={2} />
  ) : (
    <TextInput
      {...shared}
      id={id}
      maxLength={max}
      // Both the original and the field's own message.
      aria-describedby={`${describedBy} ${id}-message`}
      enterKeyHint="done"
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          leave();
        }
      }}
    />
  );
}
