"use client";

import { Button, ConfirmDialog, Icon, icons, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useRef, useState, type SubmitEvent } from "react";

import { useUsernameStatus } from "@/features/account/auth/shared";
import { accountStore } from "@/features/account/store";
import type { AuthError } from "@/features/account/types";
import { changeAddress } from "@/features/creator/refresh";
import { CREATOR_DOMAIN, pageAddress } from "@/lib/page-url";

import { TextInput } from "../form";
import { FieldGroup, FormActions } from "../list";
import { HelpGroup } from "../help-link";
import { ColumnGroups, Screen } from "../screen";
import { useSite } from "../site-context";
import { toSlug } from "./slug";

const MAX = 30;
const MIN = 3;
/** The counter shows from here on. */
const COUNT_FROM = 24;

/**
 * Seitenadresse: the address is written as an address while it is typed ("Mila Aurel" → mila-aurel),
 * checked as it goes, and changed only after a confirm that names the address that stops working.
 */
export function AddressScreen() {
  const t = useTranslations("app.settings");
  const tAuth = useTranslations("auth");
  const tApp = useTranslations("app");
  const { account } = useSite();
  const [value, setValue] = useState(account.username);
  const [left, setLeft] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // What would be saved: a dash still waiting for the next word is not part of it. The saved address
  // stays as it is until it is edited (older ones may hold "--", which writing it out would merge).
  const next = value === account.username ? value : toSlug(value, true);
  const status = useUsernameStatus(next, account.username);
  const changed = next !== account.username;
  // "unknown": the check did not get through; the change itself is decided on the server (`change_username`).
  const ready = status === "ok" || status === "unknown";

  // Reserved or taken: at once. Too short: once the field is left (not while the first letters are typed).
  const problem = error
    ? tAuth(`errors.${error}`)
    : status === "reservedUsername" || status === "usernameTaken"
      ? tAuth(`errors.${status}`)
      : next.length < MIN
        ? left
          ? t("addressTooShort")
          : undefined
        : status === "invalidUsername"
          ? tAuth("errors.invalidUsername")
          : undefined;
  const hint =
    status === "ok" ? (
      <span className="text-success-strong flex items-start gap-2">
        <Icon icon={icons.success} size="sm" className="mt-0.5 shrink-0" />
        {tAuth("fields.usernameOk", { name: next })}
      </span>
    ) : status === "checking" ? (
      <span aria-hidden>…</span>
    ) : (
      t("addressHint")
    );

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    setValue(next);
    if (changed && ready) setConfirm(true);
  };
  const change = async () => {
    // "Change address" goes away with the change. Focus that came by keyboard (on the dialog's button)
    // goes on from the field, not from the top of the page; a tap moves nothing (on a phone, a focused
    // field opens the keyboard).
    const keyboard = document.activeElement?.matches(":focus-visible") === true;
    setBusy(true);
    // With the change the server is told the old address, so it stops working now, not after its
    // cached page was shown once more.
    const result = await changeAddress(next, account.username, (value) => accountStore.changeUsername(value));
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (keyboard) form.current?.querySelector("input")?.focus();
    toast({ title: t("addressChanged", { url: pageAddress(next) }), tone: "success" });
  };

  return (
    <Screen title={t("panes.address")} back={{ href: "/app/settings", label: tApp("nav.settings") }} preview grow>
      {/* Two columns where there is the room (leftover 1): the form, and beside it its help article. */}
      <ColumnGroups>
      <FieldGroup>
        <form ref={form} noValidate onSubmit={submit} className="grid grid-cols-1 gap-5">
          <TextInput
            label={t("addressLabel")}
            ltr
            leading={`${CREATOR_DOMAIN}/`}
            value={value}
            onValue={(typed) => {
              setValue(toSlug(typed).slice(0, MAX));
              setError(null);
            }}
            onBlur={() => {
              setValue(next);
              setLeft(true);
            }}
            maxLength={MAX}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            trailing={
              value.length >= COUNT_FROM ? (
                <span aria-hidden className="text-caption text-fg-tertiary shrink-0 tabular-nums">
                  {value.length}/{MAX}
                </span>
              ) : undefined
            }
            hint={hint}
            error={problem}
          />
          {/* Shown while the new address is free (or being checked); the old one stops working, so a confirm comes first. */}
          {changed && (ready || status === "checking") ? (
            <FormActions>
              <Button type="submit" variant="primary" size="md" disabled={!ready} loading={busy}>
                {t("addressSave")}
              </Button>
            </FormActions>
          ) : null}
        </form>
      </FieldGroup>
      <HelpGroup slug="seitenadresse" />
      </ColumnGroups>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("addressConfirmTitle")}
        description={t("addressConfirmBody", { old: account.username })}
        confirmLabel={t("addressSave")}
        cancelLabel={t("cancel")}
        destructive={false}
        onConfirm={() => void change()}
      />
    </Screen>
  );
}
