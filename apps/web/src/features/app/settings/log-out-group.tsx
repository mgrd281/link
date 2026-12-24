"use client";

import { ConfirmDialog, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { accountStore, useAccount } from "@/features/account/store";

import { useHasUnsavedDraft } from "../drafts";
import { ListGroup, ListRow } from "../list";
import { useSite } from "../site-context";

/** How long a press may take before the row says that it is at it. */
const MOMENT = 400;

/** How often a newer page from elsewhere has cost a change here: gone is gone, whatever is saved after it. */
const conflicts = (): number => {
  const now = accountStore.getSnapshot();
  return now.status === "signedIn" ? (now.conflicts ?? 0) : 0;
};

/**
 * "Abmelden", as the team area does it (features/admin/shell.tsx): what waits is saved first, and what cannot be saved in
 * time is asked about before the session ends. While the question stands the store keeps trying, and once everything is
 * saved there is nothing left to ask. A legal notice typed and not saved is asked about too; only its form can save it.
 */
export function LogOutGroup() {
  const t = useTranslations("app.settings");
  const { account } = useSite();
  const snapshot = useAccount();
  const draft = useHasUnsavedDraft(account.id);
  const [step, setStep] = useState<"here" | "leaving" | "asking">("here");
  const [slow, setSlow] = useState(false);
  /** `conflicts` at the press. */
  const [before, setBefore] = useState(0);

  const leave = (options?: { giveUp: boolean }) => {
    setStep("leaving");
    accountStore.logOut(options);
  };
  const press = async () => {
    // One press is enough: the row stays where it is, and a second one asks for nothing more.
    if (step !== "here") return;
    setSlow(false);
    setBefore(conflicts());
    setStep("leaving");
    if ((await accountStore.storedInTime()) && !draft) leave();
    else setStep("asking");
  };

  useEffect(() => {
    if (step !== "leaving") return;
    const timer = window.setTimeout(() => setSlow(true), MOMENT);
    return () => window.clearTimeout(timer);
  }, [step]);

  const mayStillSave = !draft && snapshot.status === "signedIn" && !snapshot.syncError && (snapshot.conflicts ?? 0) === before;
  const waiting = step === "asking" && mayStillSave;
  useEffect(() => {
    if (!waiting) return;
    const look = () => {
      const now = accountStore.getSnapshot();
      if (now.status !== "signedIn" || now.sync !== "saved" || conflicts() !== before) return;
      setStep("leaving");
      accountStore.logOut();
    };
    look();
    // The line is back: not only with the store's next try, which may be half a minute away.
    const again = () => void accountStore.storedInTime();
    window.addEventListener("online", again);
    const unsubscribe = accountStore.subscribe(look);
    return () => {
      window.removeEventListener("online", again);
      unsubscribe();
    };
  }, [waiting, before]);

  const busy = step === "leaving" && slow;
  return (
    <>
      <ListGroup footer={accountStore.demo ? <span className="text-caption text-fg-tertiary">{t("demoNote")}</span> : undefined}>
        <ListRow icon={icons.signOut} title={t("logout")} accessory="none" busy={busy} onClick={() => void press()} />
      </ListGroup>
      <span role="status" className="sr-only">
        {busy ? t("logoutBusy") : null}
      </span>
      <ConfirmDialog
        open={step === "asking"}
        onOpenChange={(open) => {
          if (!open) setStep((now) => (now === "asking" ? "here" : now));
        }}
        title={t("logoutAsk.title")}
        description={
          <>
            {t("logoutAsk.body")} {mayStillSave ? t("logoutAsk.trying") : null}
          </>
        }
        confirmLabel={t("logoutAsk.confirm")}
        cancelLabel={t("logoutAsk.stay")}
        onConfirm={() => leave({ giveUp: true })}
      />
    </>
  );
}
