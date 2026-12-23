"use client";

import type { MediaKitReach } from "@linkyo/blocks";
import { defaultMetric, MEDIA_KIT_EXTRAS, MEDIA_KIT_LIMITS, MEDIA_KIT_METRICS, MEDIA_KIT_PLATFORMS, type MediaKitPlatform } from "@linkyo/blocks/rules";
import { Button, ConfirmDialog, Segmented, Select, Sheet } from "@linkyo/ui";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { berlinDay } from "@/features/analytics/days";
import { platformName } from "@/features/directions/shared/platforms";
import { compact } from "@/features/media-kit/format";
import { haptic } from "@/lib/haptics";

import { Disclosure, focusFirstInvalid } from "../disclosure";
import { TextInput, UrlInput } from "../form";
import { useSite } from "../site-context";
import type { FieldErrors } from "../validate";

import { KitPreviewButton, PageWords } from "./kit-preview";
import { SEGMENTS_FILL } from "./kit-sheet";
import { pagePart } from "./kit-words";
import { newReachId, useRemoveAccount, type ReachEditing } from "./reach-list";
import { useKitChange } from "./status-panel";
import { draftHandle, emptyReachDraft, handleMax, reachDraft, reachFromDraft, type ReachDraft } from "./validate-kit";

/** An error key as words: "mediaKit.*" under app.mediaKit.errors, the rest under app.errors. */
export function useKitErrorText() {
  const tErr = useTranslations("app.errors");
  const tKit = useTranslations("app.mediaKit.errors");
  return (key: string | undefined): string | undefined => {
    if (!key) return undefined;
    return key.startsWith("mediaKit.") ? tKit(key.slice("mediaKit.".length) as "count") : tErr(key as "required");
  };
}

/**
 * After a save that needs fixes, the first field to fix takes focus once it shows its error (the edit sheet's rule),
 * opening "More options" first when it is folded in there (`focusFirstInvalid`, the profile sheet's rule).
 */
export function useFocusFirstError(tries: number) {
  useEffect(() => {
    if (tries > 0) focusFirstInvalid();
  }, [tries]);
}

/** Two numbers that are the same count (nothing new to date). */
const sameNumbers = (a: MediaKitReach | undefined, b: MediaKitReach): boolean => a?.value === b.value && a?.extra?.metric === b.extra?.metric && a?.extra?.value === b.extra?.value;

/**
 * An account's sheet (ADR 0095), on the edit sheet's pattern: the platform (which sets what is counted), the
 * handle as the platform writes it (a typed name gets its "@"; one taken from the page stays as it came, so a
 * YouTube channel id never turns into an "@" handle nobody has), the profile where brands check the number, what
 * is counted, and the number as people type it ("83.1K", "83.117", "٨٣٬١١٧"), shown back the way the kit will
 * write it. A second number, a group (an account that is not the creator's own) and a note wait under "More
 * options". The kit beside it shows the draft live. Saving is one undo step; a changed number dates the reach today.
 */
export function ReachSheet({ editing, onDone }: { editing: ReachEditing; onDone: () => void }) {
  const t = useTranslations("app.mediaKit.reach");
  const tEdit = useTranslations("app.edit");
  const tFields = useTranslations("app.fields");
  const errorText = useKitErrorText();
  const { doc, setProfileDraft } = useSite();
  const { kit, change } = useKitChange();
  const remove = useRemoveAccount();
  const accounts = kit.reach ?? [];
  const source = editing.kind === "edit" ? accounts.find((account) => account.id === editing.id) : undefined;
  const [draft, setDraft] = useState<ReachDraft>(() => (source ? reachDraft(source) : emptyReachDraft(newReachId())));
  const [initial] = useState(draft);
  const [tries, setTries] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useFocusFirstError(tries);
  const result = useMemo(() => reachFromDraft(draft), [draft]);
  const errors: FieldErrors = tries > 0 ? (result.errors ?? {}) : {};
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  // The kit beside the sheet shows the draft as soon as it is an account; until then, the kit as saved.
  const shown = result.account;
  useEffect(() => {
    if (!shown) {
      setProfileDraft(null);
      return;
    }
    const exists = accounts.some((account) => account.id === shown.id);
    const reach = exists ? accounts.map((account) => (account.id === shown.id ? shown : account)) : [...accounts, shown];
    setProfileDraft({ ...doc.profile, mediaKit: { ...kit, reach } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draft's account decides; the saved kit is read as it is
  }, [JSON.stringify(shown)]);
  useEffect(() => () => setProfileDraft(null), [setProfileDraft]);

  const set = (patch: Partial<ReachDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const save = () => {
    const account = result.account;
    if (!account) {
      setTries((count) => count + 1);
      return;
    }
    const exists = accounts.some((candidate) => candidate.id === account.id);
    const reach = exists ? accounts.map((candidate) => (candidate.id === account.id ? account : candidate)) : [...accounts, account];
    const dated = (account.value !== undefined || account.extra !== undefined) && !sameNumbers(source, account);
    change({ reach, ...(dated ? { reachAsOf: berlinDay() } : {}) });
    onDone();
  };
  const close = () => {
    if (dirty) setConfirmDiscard(true);
    else onDone();
  };
  const removeThis = () => {
    if (!source) return;
    onDone();
    remove(source);
  };

  const value = result.account?.value;
  const errorCount = Object.keys(errors).length;

  return (
    <>
      <Sheet onDragClose={haptic}
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={source ? t("editTitle") : t("addTitle")}
        closeLabel={tEdit("close")}
        besidePreview
        headerAction={<KitPreviewButton className="desk:hidden" />}
        confirm={{ label: tEdit("save"), onConfirm: save }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            {source ? (
              <Button variant="destructive" icon={Trash2} className="me-auto" onClick={removeThis}>
                {t("remove")}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" onClick={save}>
              {tEdit("save")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          data-kit-reach-form
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          className="grid grid-cols-1 gap-6"
        >
          {errorCount > 0 ? (
            <p role="alert" className="rounded-md bg-danger-subtle p-3 text-small text-danger-strong">
              {tEdit("fixErrors", { count: errorCount })}
            </p>
          ) : null}
          <Select<MediaKitPlatform>
            size="auto"
            label={t("platform")}
            value={draft.platform}
            options={MEDIA_KIT_PLATFORMS.map((platform) => ({ value: platform, label: platformName(platform) }))}
            // A new platform counts what it counts ("Subscribers" on YouTube) unless something else was chosen.
            onValueChange={(platform) => set({ platform, metric: draft.metric === defaultMetric(draft.platform) ? defaultMetric(platform) : draft.metric, handle: draftHandle({ ...draft, platform }) })}
          />
          <TextInput
            label={t("handle")}
            hint={t("handleHint")}
            value={draft.handle}
            onValue={(handle) => set({ handle })}
            // A typed name gets its "@"; the handle the account came with stays as it is (`draftHandle`).
            onBlur={() => set({ handle: draftHandle(draft) })}
            // The stored form counts the "@" the sheet adds: a bare name stops one short of the limit.
            maxLength={handleMax(draft)}
            ltr
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            error={errorText(errors.handle)}
          />
          <UrlInput label={t("url")} hint={t("urlHint")} value={draft.url} onValue={(url) => set({ url })} error={errorText(errors.url)} />
          <div className="grid grid-cols-1 gap-2">
            {/* The words as the eye reads them; the segmented control carries them as its own name. */}
            <p aria-hidden className="text-small text-fg">
              {t("metric")}
            </p>
            <Segmented
              label={t("metric")}
              value={draft.metric}
              onValueChange={(metric) => set({ metric })}
              options={MEDIA_KIT_METRICS.map((metric) => ({ value: metric, label: t(`metrics.${metric}`) }))}
              className={SEGMENTS_FILL}
            />
          </div>
          <PageWords>
            {(words) => (
              <TextInput
                label={t("value")}
                // How the kit will write it, in the page's own language and marked with it: "83,1 Tsd." on a German page.
                // A note, not the live message: read with the field, not on every keystroke.
                note={value === undefined ? undefined : t.rich("valueHint", { preview: compact(value, doc.profile.locale, words("units.thousands")), page: pagePart(doc.profile.locale) })}
                value={draft.value}
                onValue={(typed) => set({ value: typed })}
                inputMode="text"
                ltr
                autoComplete="off"
                enterKeyHint="done"
                error={errorText(errors.value)}
              />
            )}
          </PageWords>
          <Disclosure summary={tFields("moreOptions")} defaultOpen={Boolean(draft.extra || draft.group || draft.note)}>
            <div className="grid grid-cols-1 gap-6 pt-4">
              <fieldset className="grid grid-cols-1 gap-3">
                <legend className="mb-2 text-small text-fg">
                  {t("extra")}
                </legend>
                <Segmented
                  label={t("extra")}
                  value={draft.extraMetric}
                  onValueChange={(extraMetric) => set({ extraMetric })}
                  options={MEDIA_KIT_EXTRAS.map((metric) => ({ value: metric, label: t(`extras.${metric}`) }))}
                  className={SEGMENTS_FILL}
                />
                <TextInput label={t("extraValue")} value={draft.extra} onValue={(extra) => set({ extra })} inputMode="text" ltr autoComplete="off" error={errorText(errors["extra.value"])} />
              </fieldset>
              <TextInput label={t("group")} hint={t("groupHint")} value={draft.group} onValue={(group) => set({ group })} maxLength={MEDIA_KIT_LIMITS.group} error={errorText(errors.group)} />
              <TextInput label={t("note")} hint={t("noteHint")} value={draft.note} onValue={(note) => set({ note })} maxLength={MEDIA_KIT_LIMITS.note} error={errorText(errors.note)} />
            </div>
          </Disclosure>
          {source ? (
            <Button variant="destructive" size="lg" block icon={Trash2} className="lg:hidden" onClick={removeThis}>
              {t("remove")}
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
