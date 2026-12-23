"use client";

import { ConfirmDialog, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { accountStore } from "@/features/account/store";
import { bookingsEnabled } from "@/lib/flags";

import { HelpLink } from "../help-link";
import { ListGroup } from "../list";
import { HELP_SWITCHES } from "../routes";
import { SwitchRow } from "../switch-row";
import { useSite } from "../site-context";
import { usePublishActions } from "./actions";
import { rememberIntroDone } from "./intro-done";
import { usePublishedDate, usePublishing } from "./publishing-context";

/**
 * The help article's own switch (`requires: "publishing"`): linked only where the help page lists it. Read from the
 * switches alone, not from the list of articles, which would travel with the settings screens (routes.test.ts holds
 * the two together).
 */
const helpListed = HELP_SWITCHES.publishing === true;

/**
 * Settings › Veröffentlichen (ADR 0098): the switch for manual publishing, alone on its pane, whose title names the
 * group. Only where the feature works (`available`) and once the welcome flow is done.
 *
 * - On: visitors keep the page as it is saved now (a toast says so). Off: saved changes are public again; with
 *   changes still private it asks first, since switching off publishes them.
 * - The switch moves at once and returns if the server says no (the toast says why). While anything of
 *   publishing is on its way it is `aria-disabled`. It is a setting, not a change of the page: no undo.
 * - The row says what the position means: private until published, or public within a minute. The footer says which
 *   version visitors see and what always applies at once (both only while on), and links to the help article.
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

  const paused = site.page.profile.visibility?.paused === true;
  // In the demo there is no public page, so no sentence about what visitors see: the demo line alone (spec §3.4).
  const status = accountStore.demo
    ? t(manual ? "setting.demo" : "setting.demoOff")
    : manual
      ? t(paused ? "setting.onPaused" : unpublished ? "setting.onPending" : "setting.on", { date })
      : null;

  return (
    <>
      <ListGroup
        footer={
          <span className="grid gap-2">
            {/* Read out when the mode changes: the owner hears what visitors now see. */}
            <span role="status">{status}</span>
            {manual ? <span>{t(bookingsEnabled ? "setting.alwaysBookings" : "setting.always")}</span> : null}
            {helpListed ? <HelpLink slug="veroeffentlichen" label={t("setting.help")} /> : null}
          </span>
        }
      >
        <SwitchRow id="manual-publishing" icon={icons.live} label={t("setting.label")} description={t(manual ? "setting.hint" : "setting.off")} checked={wanted ?? manual} busy={busy} onChecked={change} />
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
