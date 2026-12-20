"use client";

import type { MediaKit } from "@linkyo/blocks";
import { Button, ConfirmDialog, Sheet } from "@linkyo/ui";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

import { useSite } from "../site-context";

import { KitPreviewButton } from "./kit-preview";
import { haptic } from "@/lib/haptics";

/**
 * A `Segmented` in a kit sheet: on phones its segments share the row (as Design's and Stats' do, 48 px tall on touch)
 * and a long word wraps inside its segment ("Monatliche Hörer" at 320 px) instead of running past the edge; from `sm`
 * the segments sit at their own width at the start of the line.
 */
export const SEGMENTS_FILL =
  "h-auto min-h-control-md w-full pointer-coarse:min-h-control-lg *:min-w-0 *:flex-1 *:shrink max-sm:*:whitespace-normal max-sm:*:px-2 max-sm:*:py-1 max-sm:*:text-center max-sm:*:leading-snug sm:w-auto sm:justify-self-start sm:*:flex-none";

/**
 * The sheet every part of the kit is edited in (ADR 0095), on the edit sheet's pattern: Save and Cancel, a
 * question before a changed draft is thrown away, the kit beside it (`besidePreview`; the toolbar's preview on
 * smaller screens), a summary of what to fix at the top, Enter saves, and Remove for an existing entry (in the
 * footer from `lg`, at the form's end on phones, where the footer is the navigation row).
 */
export function KitSheet({
  title,
  description,
  dirty,
  errorCount,
  onSave,
  onDone,
  remove,
  form,
  children,
}: {
  title: string;
  description?: string | undefined;
  dirty: boolean;
  /** Shown as "Fix N fields" once a save was tried. */
  errorCount: number;
  onSave: () => void;
  onDone: () => void;
  remove?: { label: string; onRemove: () => void } | undefined;
  /** The form's test hook (`data-kit-<form>-form`). */
  form: string;
  children: ReactNode;
}) {
  const tEdit = useTranslations("app.edit");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const close = () => {
    if (dirty) setConfirmDiscard(true);
    else onDone();
  };
  return (
    <>
      <Sheet onDragClose={haptic}
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={title}
        description={description}
        closeLabel={tEdit("close")}
        besidePreview
        headerAction={<KitPreviewButton className="desk:hidden" />}
        confirm={{ label: tEdit("save"), onConfirm: onSave }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            {remove ? (
              <Button variant="destructive" icon={Trash2} className="me-auto" onClick={remove.onRemove}>
                {remove.label}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" onClick={onSave}>
              {tEdit("save")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          {...{ [`data-kit-${form}-form`]: "" }}
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
          className="grid grid-cols-1 gap-6"
        >
          {errorCount > 0 ? (
            <p role="alert" className="rounded-md bg-danger-subtle p-3 text-small text-danger-strong">
              {tEdit("fixErrors", { count: errorCount })}
            </p>
          ) : null}
          {children}
          {remove ? (
            <Button variant="destructive" size="lg" block icon={Trash2} className="lg:hidden" onClick={remove.onRemove}>
              {remove.label}
            </Button>
          ) : null}
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </Sheet>
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title={tEdit("discardTitle")}
        description={tEdit("discardBody")}
        confirmLabel={tEdit("discard")}
        cancelLabel={tEdit("keepEditing")}
        onConfirm={() => {
          setConfirmDiscard(false);
          onDone();
        }}
      />
    </>
  );
}

/**
 * The kit beside an open sheet shows the draft as soon as it makes a valid part (`patch`), the saved kit until
 * then; closing the sheet shows the saved kit again.
 */
export function useKitDraft(patch: Partial<MediaKit> | null) {
  const { doc, setProfileDraft } = useSite();
  const json = JSON.stringify(patch);
  useEffect(() => {
    setProfileDraft(patch ? { ...doc.profile, mediaKit: { ...doc.profile.mediaKit, ...patch } } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draft decides; the saved page is read as it is
  }, [json]);
  useEffect(() => () => setProfileDraft(null), [setProfileDraft]);
}
