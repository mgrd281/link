"use client";

import type { BlockOf } from "@linkyo/blocks";
import { hasImage, MAX_GALLERY_IMAGES, NO_IMAGE } from "@linkyo/blocks/rules";
import { Button } from "@linkyo/ui";
import { ImagePlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { supabaseEnabled } from "@/lib/supabase/config";

import { FormSection, ImageInput, ItemThumb, Repeater, TextInput } from "./form";
import { batchProblem, galleryImageKind, pickFiles, prepareAll, prepareAndStore, storedImage, type PreparedImage } from "./images";
import { useMediaOwner } from "./media-owner";
import { FOLD_FROM } from "./repeater-fold";

type Gallery = BlockOf<"gallery">;
type Photo = Gallery["images"][number];

/**
 * A photo's place after its picture was removed in its row: the form asks for one before the gallery is saved. A new
 * object each time, so each such place is told apart from the others (an edit finds its item by what it is).
 */
const noImage = (): Photo => ({ src: NO_IMAGE, alt: "" });

/** A photo that is there but has no description yet (screen readers skip it; the page shows it as decoration). */
const waitsForAlt = (image: Photo) => hasImage(image) && image.alt.trim() === "";

/** How many more photos the gallery takes (ADR 0096): 50 less the ones it holds, never below 0. */
export function galleryRoom(block: Gallery): number {
  return Math.max(0, MAX_GALLERY_IMAGES - block.images.length);
}

/**
 * The gallery with one more photo at its end, without a description yet; `added` is false (and the block the
 * same) when the gallery is already full.
 */
export function appendGalleryPhoto(block: Gallery, prepared: PreparedImage): { block: Gallery; added: boolean } {
  if (galleryRoom(block) === 0) return { block, added: false };
  return { block: { ...block, images: [...block.images, storedImage(prepared, "")] }, added: true };
}

/** What one "Add photos" came to. */
export interface GalleryBatch {
  /** Photos that are in the gallery now. */
  added: number;
  /** Photos that did not fit: picked beyond the room there was, or the gallery filled up while they were prepared. */
  skipped: number;
  /** Photos that could not be prepared or stored. */
  failed: number;
  /** The form closed before the batch was through: nothing more was applied. */
  aborted: boolean;
  /**
   * What to say about the failed photos (`batchProblem`): why, when none of the photos could be prepared (one PDF,
   * a file over 25 MB: trying again cannot help), else how many; null when none failed.
   */
  problem: ReturnType<typeof batchProblem>;
}

/**
 * One "Add photos" (ADR 0096). Only the first `room` files are prepared (the others are never decoded and count
 * as skipped). They are prepared three at a time, and each one is handed to `apply` as soon as it and every photo
 * picked before it have settled, in the picked order. `apply` puts it on the latest draft and answers whether it
 * fit; one that no longer fits counts as skipped. Once `signal` is aborted nothing is applied any more and no
 * further photo is prepared.
 */
export async function runGalleryBatch(input: {
  files: readonly File[];
  room: number;
  prepare: (file: File) => Promise<PreparedImage>;
  apply: (prepared: PreparedImage) => boolean;
  signal?: AbortSignal | undefined;
  onProgress?: ((settled: number, total: number) => void) | undefined;
}): Promise<GalleryBatch> {
  const { files, room, prepare, apply, signal, onProgress } = input;
  const take = files.slice(0, Math.max(0, Math.floor(room)));
  let skipped = files.length - take.length;
  let added = 0;
  if (take.length === 0) return { added, skipped, failed: 0, aborted: signal?.aborted === true, problem: null };
  // The kind and the owner are `prepare`'s own (the form binds them); the pool only needs the files.
  const result = await prepareAll(take, "photo", null, {
    prepare: (file) => prepare(file),
    ...(signal ? { signal } : {}),
    ...(onProgress ? { onProgress } : {}),
    onImage: (image) => {
      if (signal?.aborted) return;
      if (apply(image)) added += 1;
      else skipped += 1;
    },
  });
  return { added, skipped, failed: result.failed, aborted: result.aborted, problem: batchProblem(result) };
}

/**
 * How the last "Add photos" ended (ADR 0096): a polite status with how many were added (on the page, and in the
 * accessibility tree, from the start, so the words that arrive at the end are read out; it takes no room while
 * empty), and alerts for the photos that did not fit and for those that failed. When none of the photos could be
 * added, the alert says why, in the words one picture gets (`app.form.imageErrors.*`, as the project form and the Add
 * sheet say it): trying again cannot help a PDF or a file over 25 MB.
 */
export function GalleryOutcome({ outcome }: { outcome: GalleryBatch | null }) {
  const t = useTranslations("app.fields");
  const tForm = useTranslations("app.form");
  const problem = outcome?.problem ?? null;
  return (
    <>
      <p role="status" className="text-small empty:sr-only">
        {outcome && outcome.added > 0 ? t("photosAdded", { count: outcome.added }) : null}
      </p>
      {outcome && outcome.skipped > 0 ? (
        <p role="alert" className="text-small text-danger-strong">
          {t("photosSkipped", { skipped: outcome.skipped, max: MAX_GALLERY_IMAGES })}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="text-small text-danger-strong">
          {"reason" in problem ? tForm(`imageErrors.${problem.reason}`) : t("photosFailed", { count: problem.failed })}
        </p>
      ) : null}
    </>
  );
}

/**
 * The gallery's form (ADR 0096), alike to a project's pictures (`PictureFields`): the title, then the photos with
 * the rights line, "Add photos" (many at once) and the count. While a batch runs a line says how many are ready
 * and Save waits (`onBusy`); each photo lands on the latest draft as soon as it is ready, and every edit the creator
 * makes meanwhile is put on the latest draft too (the title, a description, a replaced, moved or removed photo), so
 * neither drops the other. At the end a status says how many were added, and alerts say how many did not fit or
 * failed, and why when none came through. At 50 photos "Add photos" stays where it is and says why it does nothing;
 * it takes focus when the last photo is removed. Photos without a description are counted, with a way to the first
 * one. From six photos the list folds into rows with a thumbnail.
 */
export function GalleryFields({
  block,
  onChange,
  err,
  onBusy,
  attempt = 0,
}: {
  block: Gallery;
  onChange: (block: Gallery) => void;
  err: (path: string) => string | undefined;
  /** Told when a batch starts and when it is through or stopped (`editor.setBusy`): Save waits meanwhile. */
  onBusy?: ((busy: boolean) => void) | undefined;
  /** The editor's failed saves: after one, the first photo to fix opens (a folded list). */
  attempt?: number | undefined;
}) {
  const t = useTranslations("app.fields");
  const tPortfolio = useTranslations("app.portfolio");
  const owner = useMediaOwner();
  const fullId = useId();
  const kind = galleryImageKind(supabaseEnabled);
  // The latest draft and callbacks, for the photos that arrive after this render: each lands on what the creator
  // has now, with the descriptions, moves and removals made during the batch (the `useLinkTitle` pattern), and each
  // of the creator's edits is put on it in turn. A render can show a draft this form handed on before its latest one
  // (a photo arrived between that render and its effect): such a draft never takes the place of the latest, or the
  // photo after it would drop that photo. Taken in before the browser hands over the next event (a layout effect),
  // so an edit never lands on a draft the form was already past.
  const latest = useRef({ block, onChange, onBusy });
  const handed = useRef<WeakSet<Gallery> | null>(null);
  useLayoutEffect(() => {
    const own = handed.current?.has(block) === true;
    latest.current = { block: own ? latest.current.block : block, onChange, onBusy };
  });
  const batch = useRef<AbortController | null>(null);
  // A pick whose picker is open: not a batch yet (see `add`).
  const picking = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<GalleryBatch | null>(null);
  // "Add descriptions": the photo to open at its description, once per press.
  const [describe, setDescribe] = useState<{ index: number; seq: number } | null>(null);
  // Where focus goes once the last photo is removed (the list has no Add button of its own).
  const addButton = useRef<HTMLButtonElement>(null);

  // The form goes (Cancel, the sheet closed, another block): the batch stops. No further photo is prepared and
  // none is applied; the at most three in flight finish their upload and are dropped.
  useEffect(
    () => () => {
      picking.current?.abort();
      const running = batch.current;
      if (!running) return;
      batch.current = null;
      running.abort();
      latest.current.onBusy?.(false);
    },
    [],
  );

  /** A change made here: the next photo of a batch builds on it, even before the form shows it. */
  const emit = (next: Gallery) => {
    handed.current ??= new WeakSet();
    handed.current.add(next);
    latest.current = { ...latest.current, block: next };
    latest.current.onChange(next);
  };
  const apply = (prepared: PreparedImage) => {
    const { block: next, added } = appendGalleryPhoto(latest.current.block, prepared);
    if (added) emit(next);
    return added;
  };

  const images = block.images;
  const full = galleryRoom(block) === 0;
  const running = progress !== null;
  const add = async () => {
    // Full or already adding: the button says so (aria-disabled, loading) and does nothing.
    if (full || batch.current) return;
    const controller = new AbortController();
    // The form went (Cancel, the sheet closed): asked again after every wait.
    const gone = () => controller.signal.aborted;
    // The batch starts only once files come back. A picker dismissed without a word (no `cancel` event, as in
    // Safari before 16.4) leaves a pick that never answers, and "Add photos" must still work after it.
    picking.current = controller;
    const files = await pickFiles({ multiple: true });
    if (picking.current === controller) picking.current = null;
    // Nothing picked, or the form went while the picker was open.
    if (files.length === 0 || gone()) return;
    batch.current = controller;
    const room = galleryRoom(latest.current.block);
    setOutcome(null);
    const total = Math.min(files.length, room);
    if (total > 0) {
      setProgress({ done: 0, total });
      latest.current.onBusy?.(true);
    }
    const result = await runGalleryBatch({
      files,
      room,
      prepare: (file) => prepareAndStore(file, kind, owner),
      apply,
      signal: controller.signal,
      onProgress: (done, all) => setProgress({ done, total: all }),
    });
    if (gone()) return;
    batch.current = null;
    setProgress(null);
    if (total > 0) latest.current.onBusy?.(false);
    setOutcome(result);
  };

  const waiting = images.filter(waitsForAlt).length;
  const describeFirst = () => {
    const index = images.findIndex(waitsForAlt);
    if (index >= 0) setDescribe((current) => ({ index, seq: (current?.seq ?? 0) + 1 }));
  };

  return (
    <>
      <TextInput label={t("titleOptional")} value={block.title ?? ""} onValue={(title) => emit({ ...latest.current.block, title: title || undefined })} maxLength={80} />
      <FormSection title={t("photos")} description={err("images") ?? t("photosHint", { max: MAX_GALLERY_IMAGES })}>
        <p className="text-small font-regular text-fg-secondary">{tPortfolio("rights")}</p>
        <div className="flex flex-wrap items-center gap-3">
          {/* At 50 the button stays where focus may be, and its description says why it does nothing. */}
          <Button
            ref={addButton}
            variant="tinted"
            icon={ImagePlus}
            loading={running}
            aria-disabled={full || undefined}
            aria-describedby={full ? fullId : undefined}
            onClick={() => void add()}
          >
            {t("addPhotos")}
          </Button>
          <span className="text-small text-fg-secondary tabular-nums">{t("photoCount", { count: images.length, max: MAX_GALLERY_IMAGES })}</span>
        </div>
        {/* Not read out after every photo (that would be noise): the status below says how it ended. */}
        {progress ? <p className="text-small font-regular text-fg-secondary">{t("photosProgress", progress)}</p> : null}
        <GalleryOutcome outcome={outcome} />
        {full ? (
          <p id={fullId} className="text-small font-regular text-fg-secondary">
            {t("photosFull")}
          </p>
        ) : null}
        {waiting > 0 ? (
          <div className="grid grid-cols-1 gap-3 rounded-md border border-line-strong bg-surface p-3">
            <p data-alt-missing className="text-small">
              {t("photosNoAlt", { count: waiting })}
            </p>
            <Button type="button" variant="primary" className="justify-self-start" onClick={describeFirst}>
              {t("describePhotos")}
            </Button>
          </div>
        ) : null}
        {/* Photos are added only with the button above (max 0: the list has no Add button of its own). A batch
            opens no row: its photos stay folded. A change in the list is put on the latest draft (`edit`), so the
            photos a batch added after this render stay. */}
        <Repeater<Photo>
          items={images}
          onItems={(_, edit) => emit({ ...latest.current.block, images: edit(latest.current.block.images) })}
          make={noImage}
          max={0}
          emptyFocus={addButton}
          itemLabel={(_, index) => t("photoN", { n: index + 1 })}
          addLabel={t("addPhotos")}
          fold={{
            from: FOLD_FROM,
            thumb: (image) => <ItemThumb image={image} />,
            // A description keeps its own direction inside the row (a German one on an Arabic page).
            detail: (image) => (image.alt.trim() ? <bdi>{image.alt.trim()}</bdi> : t("photoNoAlt")),
            problem: (index) => err(`images.${String(index)}.src`) ?? null,
            attempt,
            show: describe ?? undefined,
          }}
          render={(image, update, index) => (
            <ImageInput label={t("photoN", { n: index + 1 })} kind={kind} image={image} onImage={(next) => update(next ?? noImage())} error={err(`images.${String(index)}.src`)} />
          )}
        />
      </FormSection>
    </>
  );
}
