"use client";

import { Button, Icon, IconButton, icons, TextField, toast } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useState, type SubmitEvent } from "react";

import { Panel } from "@/features/app/plain-screen";
import { isEmail } from "@/lib/is-email";

import { bdi, isolate } from "../bidi";
import { EmailText } from "../email-text";
import { dateTime } from "../format";
import { STEP_UP_CANCELLED } from "../mfa/step-up";
import { focusIfLost } from "../pager";
import { useAdmin } from "../session";
import type { PreparedDraft } from "../types";
import { usePageActions } from "./actions";
import { Locked } from "./locked";

const HEADING = "invites-title";

/**
 * Who may take a page of the team over. The database keeps a checksum of each address and never the address, so an invite
 * is told by when it came, to the minute, and by whom.
 */
export function TeamInvitesPanel({ slug, server }: { slug: string; server: NonNullable<PreparedDraft["server"]> }) {
  const t = useTranslations("admin.creator.invites");
  const locale = useLocale();
  const { db, can } = useAdmin();
  const actions = usePageActions();
  const allowed = can("invites.manage");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<"invalid" | "duplicate" | "limit" | "failed" | null>(null);
  /** What is on its way: a new invite, or the id of the one that goes. */
  const [busy, setBusy] = useState<string | null>(null);

  const refuse = (why: NonNullable<typeof error>) => {
    setError(why);
    document.getElementById("invite-email")?.focus();
  };
  const add = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy !== null) return;
    const value = email.trim().toLowerCase();
    if (!isEmail(value)) {
      refuse("invalid");
      return;
    }
    setBusy("new");
    const outcome = await actions.invite(slug, value);
    setBusy(null);
    if (outcome === STEP_UP_CANCELLED) return;
    if (outcome !== true) {
      refuse(outcome === "duplicate" || outcome === "limit" ? outcome : "failed");
      return;
    }
    setEmail("");
    toast({ title: t("invited"), tone: "success" });
  };
  const remove = async (id: string) => {
    if (busy !== null) return;
    setBusy(id);
    const outcome = await actions.uninvite(slug, id);
    setBusy(null);
    if (outcome === STEP_UP_CANCELLED) return;
    if (outcome !== true) toast({ title: t("errors.failed"), tone: "danger" });
    // The row is gone, and its button with it.
    else focusIfLost(HEADING);
  };

  return (
    <Panel title={t("title")} id={HEADING}>
      <p className="text-small text-fg-secondary">{t("body")}</p>
      {server.invites.length > 0 ? (
        <ul className="grid grid-cols-1 gap-2">
          {server.invites.map(({ id, at, by }) => {
            const when = dateTime(at, locale);
            const member = by === null ? null : (db.members.find((one) => one.email === by)?.name ?? by);
            return (
              <li key={id} className="flex min-w-0 items-center gap-2 rounded-md border border-line ps-3 pe-1">
                <Icon icon={icons.email} size="sm" className="shrink-0 text-fg-tertiary" />
                <span className="min-w-0 flex-1 py-2 text-start text-small wrap-anywhere">
                  <EmailText>{member === null ? t.rich("atUnknown", { date: when, bdi }) : t.rich("at", { date: when, member, bdi })}</EmailText>
                </span>
                {allowed ? <IconButton icon={icons.close} size="sm" label={t("removeAt", { date: when })} loading={busy === id} onClick={() => void remove(id)} /> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-md bg-warning-subtle px-3 py-2 text-small text-warning-strong">{t("none")}</p>
      )}
      {allowed ? (
        <form noValidate onSubmit={(event) => void add(event)} className="grid grid-cols-1 gap-2">
          <TextField
            id="invite-email"
            label={t("add")}
            type="email"
            ltr
            icon={icons.email}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
            autoComplete="off"
            inputMode="email"
            error={error ? t.markup(`errors.${error}`, { bdi: isolate }) : undefined}
          />
          <Button type="submit" icon={icons.add} loading={busy === "new"} className="justify-self-start">
            {t("addButton")}
          </Button>
        </form>
      ) : (
        <Locked>{t("locked")}</Locked>
      )}
      <p className="text-small text-fg-secondary">{t("effective")}</p>
      <p className="text-caption text-fg-tertiary">{t("privacyTeam")}</p>
    </Panel>
  );
}
