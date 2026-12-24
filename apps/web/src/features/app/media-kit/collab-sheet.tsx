"use client";

import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { TextInput, UrlInput } from "../form";
import type { FieldErrors } from "../page-rules";

import { isolated, newKitId, useKitEntries, withEntry } from "./kit-list";
import { KitSheet, useKitDraft } from "./kit-sheet";
import { useFocusFirstError, useKitErrorText } from "./kit-errors";
import { collabDraft, collabFromDraft, emptyCollabDraft, type CollabDraft } from "./validate-kit";

/** Which collaboration a sheet edits: a new one, or one of the kit's by id. */
export type CollabEditing = { kind: "create" } | { kind: "edit"; id: string };

/**
 * A past collaboration's sheet (ADR 0095): the brand or partner, what it was, the year and, when the work can be
 * seen somewhere, the link to it (the kit's row then links there, so a brand can check it). The kit beside it
 * shows the draft live; saving is one undo step.
 */
export function CollabSheet({ editing, onDone }: { editing: CollabEditing; onDone: () => void }) {
  const t = useTranslations("app.mediaKit.collabs");
  const errorText = useKitErrorText();
  const { entries, save, remove } = useKitEntries("collabs");
  const source = editing.kind === "edit" ? entries.find((collab) => collab.id === editing.id) : undefined;
  const [draft, setDraft] = useState<CollabDraft>(() => (source ? collabDraft(source) : emptyCollabDraft(newKitId("collab"))));
  const [initial] = useState(draft);
  const [tries, setTries] = useState(0);
  useFocusFirstError(tries);
  const result = useMemo(() => collabFromDraft(draft), [draft]);
  const errors: FieldErrors = tries > 0 ? (result.errors ?? {}) : {};
  const set = (patch: Partial<CollabDraft>) => setDraft((current) => ({ ...current, ...patch }));

  // The kit beside the sheet: the draft as soon as it is a collaboration.
  const shown = result.collab;
  useKitDraft(shown ? { collabs: withEntry(entries, shown) } : null);

  const onSave = () => {
    if (!result.collab) {
      setTries((count) => count + 1);
      return;
    }
    save(result.collab);
    onDone();
  };

  return (
    <KitSheet
      title={source ? t("editTitle") : t("addTitle")}
      form="collab"
      dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
      errorCount={Object.keys(errors).length}
      onSave={onSave}
      onDone={onDone}
      remove={
        source
          ? {
              label: t("remove"),
              onRemove: () => {
                onDone();
                remove(source, t("removed", { name: isolated(source.brand) }));
              },
            }
          : undefined
      }
    >
      <TextInput label={t("brand")} value={draft.brand} onValue={(brand) => set({ brand })} maxLength={MEDIA_KIT_LIMITS.brand} error={errorText(errors.brand)} />
      <TextInput label={t("work")} hint={t("workHint")} value={draft.work} onValue={(work) => set({ work })} maxLength={MEDIA_KIT_LIMITS.collabWork} error={errorText(errors.work)} />
      <TextInput
        label={t("year")}
        value={draft.year}
        onValue={(year) => set({ year })}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        ltr
        className="w-32"
        error={errorText(errors.year)}
      />
      <UrlInput label={t("url")} hint={t("urlHint")} value={draft.url} onValue={(url) => set({ url })} error={errorText(errors.url)} />
    </KitSheet>
  );
}
