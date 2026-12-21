"use client";

import { ConfirmDialog, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { accountStore } from "@/features/account/store";
import { articleListed, HELP_ARTICLES } from "@/features/help/articles";
import { bookingsEnabled } from "@/lib/flags";

import { HelpLink } from "../help-link";
import { ListGroup } from "../list";
import { HELP_SWITCHES } from "../routes";
import { SwitchListRow } from "../settings/switch-list-row";
import { useSite } from "../site-context";
import { usePublishActions } from "./actions";
import { rememberIntroDone } from "./intro-done";
import { usePublishedDate, usePublishing } from "./publishing-context";

/** The help article's own switch (`requires: "publishing"`): linked only where the help page lists it. */
const ARTICLE = HELP_ARTICLES.find((article) => article.slug === "veroeffentlichen");
const helpListed = ARTICLE !== undefined && articleListed(ARTICLE, HELP_SWITCHES);

/**
 * Settings › Sichtbarkeit › "Veröffentlichen" (ADR 0098): the switch for manual publishing, after "Deine Seite".
 * Only where the feature works (`available`) and once the welcome flow is done.
 *
 * - On: visitors keep the page as it is saved now (a toast says so). Off: saved changes are public again; with
 *   changes still private it asks first, since switching off publishes them.
 * - The switch moves at once and returns if the server says no (the toast says why). While anything of
 *   publishing is on its way it is `aria-disabled`. It is a setting, not a change of the page: no undo.
 * - The footer says what visitors see now, what always applies at once, and links to the help article.
 */
export function ManualSwitch() {
  const t = useTranslations("app.publishing");
  const tEdit = useTranslations("app.edit");
  const publishing = usePublishing();
  const actions = usePublishActions();
  const { account, site } = useSite();
  const date = usePublishedDate(publishing?.publishedAt ?? null);
  // The position asked for, until the store has answered.
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  if (!publishing?.available || !actions || !site.onboarded) return null;
  const { manual, unpublished, busy } = publishing;
  const { setManual } = actions;

  const apply = async (on: boolean) => {
    setWanted(on);
    try {
      await setManual(on);
    } finally {
      setWanted(null);
    }
  };
  const change = (on: boolean) => {
    if (busy || on === manual) return;
    // Switching here uses up Home's offer on this device too.
    rememberIntroDone(account.id);
    if (!on && unpublished) setAsking(true);
    else void apply(on);
  };

  // In the demo there is no public page, so no sentence about what visitors see: the demo line alone (spec §3.4).
  const status = accountStore.demo ? t("setting.demo") : manual ? (unpublished ? t("setting.onPending", { date }) : t("setting.on", { date })) : t("setting.off");

  return (
    <>
      <ListGroup
        title={t("setting.group")}
        titleId="visibility-publishing"
        footer={
          <span className="grid gap-2">
            {/* Read out when the mode changes: the owner hears what visitors now see. */}
            <span role="status">{status}</span>
            <span>{t(bookingsEnabled ? "setting.alwaysBookings" : "setting.always")}</span>
            {helpListed ? <HelpLink slug="veroeffentlichen" label={t("setting.label")} /> : null}
          </span>
        }
      >
        <SwitchListRow id="manual-publishing" icon={icons.live} label={t("setting.label")} description={t("setting.hint")} checked={wanted ?? manual} busy={busy} onChecked={change} />
      </ListGroup>
      <ConfirmDialog
        console
        open={asking}
        onOpenChange={setAsking}
        title={t("setting.offTitle")}
        description={t("setting.offBody")}
        confirmLabel={t("setting.offConfirm")}
        cancelLabel={tEdit("cancel")}
        destructive={false}
        onConfirm={() => void apply(false)}
        initialFocus="cancel"
      />
    </>
  );
}
