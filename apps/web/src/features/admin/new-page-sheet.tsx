"use client";

import { RESERVED_USERNAMES } from "@linkyo/blocks";
import { isUsernameFormat } from "@linkyo/blocks/rules";
import { Button, icons, Select, Sheet, TextField, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useRef, useState, type SubmitEvent } from "react";

import { useRouter } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { isEmail } from "@/lib/is-email";
import { CREATOR_DOMAIN } from "@/lib/page-url";

import { isolate } from "./bidi";
import type { CreatorRow } from "./data";
import { STEP_UP_CANCELLED } from "./mfa/step-up";
import { usePageActions } from "./prepared/actions";
import { newEnding, withEnding } from "./prepared/ending";
import { useAdmin } from "./session";
import { blankPreparedPage } from "./store";
import { LOCALES, type Locale } from "./types";

const slugPattern = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/;
const clean = (value: string) => value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64);

/** What is wrong with a link; `used` are the links that are taken. */
export const slugProblem = (link: string, used: readonly string[]): "invalid" | "taken" | null => (!slugPattern.test(link) ? "invalid" : used.includes(link) ? "taken" : null);

export interface NewPageSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taken: CreatorRow[];
  team: boolean;
  links: readonly string[];
  defaultLocale: Locale;
}

/**
 * Name, address, language and (optionally, for who may invite) the creator's email: everything else happens in the editor.
 * A page for the `team` gets a link nobody guesses, because the link is all that protects it once it is online. `links`:
 * those the code uses, which no page of the team can have.
 */
export function NewPageSheet({ open, onOpenChange, taken, team, links, defaultLocale }: NewPageSheetProps) {
  const t = useTranslations("admin.creators.create");
  const tLocales = useTranslations("admin.locales");
  const { can } = useAdmin();
  const actions = usePageActions();
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [locale, setLocale] = useState<Locale>(defaultLocale);
  const [email, setEmail] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  /** One for as long as the sheet is open, so the link stands still while the address is typed. */
  const [ending, setEnding] = useState(newEnding);
  /** The link the database refused: somebody was faster than the list. */
  const [refused, setRefused] = useState<string | null>(null);
  /** Counts how often the sheet was closed: an answer that comes after that opens nothing. */
  const closed = useRef(0);

  const address = slug ?? (team ? withEnding(username, ending) : username);
  const usernameError = !isUsernameFormat(username)
    ? "invalid"
    : RESERVED_USERNAMES.has(username)
      ? "reserved"
      : taken.some((row) => row.username === username)
        ? "taken"
        : null;
  const slugError = slugProblem(address, [...taken.map((row) => row.slug), ...(team ? links : []), ...(refused === null ? [] : [refused])]);
  const emailError = email.trim() && !isEmail(email) ? "invalid" : null;
  const nameError = name.trim() ? null : "missing";

  const reset = () => {
    setName("");
    setUsername("");
    setSlug(null);
    setEmail("");
    setTried(false);
    setEnding(newEnding());
    setRefused(null);
  };

  /** Abbrechen, Esc, the cross and a tap beside the sheet are the same: what is on its way opens nothing any more. */
  const close = () => {
    closed.current += 1;
    onOpenChange(false);
    reset();
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setTried(true);
    const first = nameError ? "new-name" : usernameError ? "new-username" : slugError ? "new-slug" : emailError ? "new-email" : null;
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    const displayName = name.trim();
    const visit = closed.current;
    setBusy(true);
    const outcome = await actions.create(
      {
        slug: address,
        name: { [locale]: displayName },
        username,
        pages: { [locale]: blankPreparedPage(displayName, username, locale) },
        theme: { template: "nocturne" },
        invites: email.trim() ? [email.trim().toLowerCase()] : [],
        verified: false,
        status: "draft",
      },
      team,
    );
    setBusy(false);
    if (outcome === STEP_UP_CANCELLED || visit !== closed.current) return;
    if (outcome === "slugTaken") {
      setRefused(address);
      document.getElementById("new-slug")?.focus();
      return;
    }
    if (outcome !== true) {
      toast({ title: outcome === "limit" ? t.markup("limit", { bdi: isolate }) : t("failed"), tone: "danger" });
      return;
    }
    close();
    router.push(`/admin/creators/${address}`);
  };

  return (
    <Sheet onDragClose={haptic}
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else close();
      }}
      title={t("title")}
      description={t("lead")}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("cancel")}
          </Button>
          <Button variant="primary" type="submit" form="new-page-form" loading={busy}>
            {t("submit")}
          </Button>
        </>
      }
    >
      <form id="new-page-form" noValidate onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-5">
        <TextField id="new-name" label={t("name")} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required error={tried && nameError ? t("nameMissing") : undefined} />
        <TextField
          id="new-username"
          label={t("username")}
          ltr
          leading={`${CREATOR_DOMAIN}/`}
          value={username}
          onChange={(event) => setUsername(clean(event.target.value).slice(0, 30))}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          required
          hint={t("usernameHint")}
          error={(tried || username.length >= 3) && usernameError ? t.markup(`usernameErrors.${usernameError}`, { bdi: isolate }) : undefined}
        />
        <TextField
          id="new-slug"
          label={t("slug")}
          ltr
          leading="/p/"
          value={address}
          onChange={(event) => setSlug(clean(event.target.value))}
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          hint={team ? t("slugHintTeam") : t("slugHint")}
          error={tried && slugError ? t.markup(`slugErrors.${slugError}`, { bdi: isolate }) : undefined}
        />
        <Select size="auto" label={t("locale")} value={locale} onValueChange={setLocale} options={LOCALES.map((value) => ({ value, label: tLocales(value) }))} />
        {can("invites.manage") ? (
          <TextField
            id="new-email"
            label={t("email")}
            type="email"
            ltr
            icon={icons.email}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="off"
            inputMode="email"
            hint={t("emailHint")}
            error={tried && emailError ? t("emailInvalid") : undefined}
          />
        ) : null}
      </form>
    </Sheet>
  );
}
