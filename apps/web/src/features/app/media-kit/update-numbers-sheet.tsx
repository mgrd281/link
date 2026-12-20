"use client";

import { Button, ConfirmDialog, Sheet, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { berlinDay } from "@/features/analytics/days";
import { PlatformGlyph, platformName } from "@/features/directions/shared/platforms";
import { compact } from "@/features/media-kit/format";
import { haptic } from "@/lib/haptics";

import { TextInput, UrlInput } from "../form";
import { useSite } from "../site-context";

import { KitPreviewButton, PageWords } from "./kit-preview";
import { pagePart } from "./kit-words";
import { parseCount } from "./parse-count";
import { useFocusFirstError, useKitErrorText } from "./reach-sheet";
import { useKitChange } from "./status-panel";
import { typedNumbers, updatedReach, type TypedNumbers } from "./validate-kit";

/**
 * "Update numbers" (ADR 0095): every account's number, and its second number where it has one, in one form, for
 * the day the creator copies them from their apps, with the profile's address for an account saved without one. One
 * save is one step of the page's history and dates the reach today, whatever changed: the creator has checked them
 * all.
 */
export function UpdateNumbersSheet({ onDone }: { onDone: () => void }) {
  const t = useTranslations("app.mediaKit.reach");
  const tEdit = useTranslations("app.edit");
  const errorText = useKitErrorText();
  const { doc, setProfileDraft } = useSite();
  const { kit, change } = useKitChange();
  const accounts = useMemo(() => kit.reach ?? [], [kit.reach]);
  const [typed, setTyped] = useState<TypedNumbers>(() => typedNumbers(accounts));
  const [initial] = useState(typed);
  const [tries, setTries] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useFocusFirstError(tries);
  const result = useMemo(() => updatedReach(accounts, typed), [accounts, typed]);
  const errors = tries > 0 ? result.errors : {};
  const dirty = JSON.stringify(typed) !== JSON.stringify(initial);

  // The kit beside the sheet follows the numbers as they are typed, once they read as numbers.
  useEffect(() => {
    setProfileDraft(result.reach ? { ...doc.profile, mediaKit: { ...kit, reach: result.reach } } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the typed numbers decide; the saved kit is read as it is
  }, [JSON.stringify(result.reach)]);
  useEffect(() => () => setProfileDraft(null), [setProfileDraft]);

  const save = () => {
    if (!result.reach) {
      setTries((count) => count + 1);
      return;
    }
    change({ reach: result.reach, reachAsOf: berlinDay() });
    toast({ title: t("updated"), tone: "success" });
    onDone();
  };
  const close = () => {
    if (dirty) setConfirmDiscard(true);
    else onDone();
  };
  const set = (id: string, patch: Partial<TypedNumbers[string]>) => setTyped((current) => ({ ...current, [id]: { value: "", extra: "", url: "", ...current[id], ...patch } }));
  const errorCount = Object.keys(errors).length;

  return (
    <>
      <Sheet onDragClose={haptic}
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={t("update")}
        description={t("updateHint")}
        closeLabel={tEdit("close")}
        besidePreview
        headerAction={<KitPreviewButton className="desk:hidden" />}
        confirm={{ label: tEdit("save"), onConfirm: save }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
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
          data-kit-update-form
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
          {/* The kit's words in the page's language, for the line under each number: how the kit will write it. */}
          <PageWords>
            {(words) => {
              const shownAs = (typedValue: string | undefined) => {
                const count = typedValue === undefined || typedValue.trim() === "" ? null : parseCount(typedValue);
                return count === null ? undefined : t.rich("valueHint", { preview: compact(count, doc.profile.locale, words("units.thousands")), page: pagePart(doc.profile.locale) });
              };
              return accounts.map((account) => (
                // One account after the other, a hairline between them; its name heads its fields (a floated legend is
                // laid out as a row of the grid, not drawn on a frame).
                <fieldset key={account.id} data-kit-update={account.id} className="grid grid-cols-1 gap-4 border-t border-line pt-6 first-of-type:border-t-0 first-of-type:pt-0">
                  <legend className="float-start flex w-full min-w-0 items-center gap-3 text-body font-semibold">
                    <span className="grid size-control-sm shrink-0 place-items-center rounded-sm bg-tinted text-tinted-fg">
                      <PlatformGlyph platform={account.platform} size="sm" />
                    </span>
                    <bdi dir="ltr" className="min-w-0 truncate">
                      {account.handle}
                    </bdi>
                    <span className="shrink-0 text-small font-regular text-fg-secondary">{platformName(account.platform)}</span>
                  </legend>
                  {/* Only for an account saved without its profile (the saved kit decides, so the field stays while it is
                      typed): a number needs it, and this is where it can be given. */}
                  {account.url === undefined ? (
                    <UrlInput label={t("url")} hint={t("urlHint")} value={typed[account.id]?.url ?? ""} onValue={(url) => set(account.id, { url })} error={errorText(errors[`${account.id}.url`])} />
                  ) : null}
                  <TextInput
                    label={t(`metrics.${account.metric}`)}
                    value={typed[account.id]?.value ?? ""}
                    onValue={(value) => set(account.id, { value })}
                    inputMode="text"
                    ltr
                    autoComplete="off"
                    enterKeyHint="done"
                    note={shownAs(typed[account.id]?.value)}
                    error={errorText(errors[`${account.id}.value`])}
                  />
                  {account.extra ? (
                    <TextInput
                      label={t(`extras.${account.extra.metric}`)}
                      value={typed[account.id]?.extra ?? ""}
                      onValue={(extra) => set(account.id, { extra })}
                      inputMode="text"
                      ltr
                      autoComplete="off"
                      note={shownAs(typed[account.id]?.extra)}
                      error={errorText(errors[`${account.id}.extra`])}
                    />
                  ) : null}
                </fieldset>
              ));
            }}
          </PageWords>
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
