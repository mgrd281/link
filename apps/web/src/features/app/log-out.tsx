"use client";

import type { ConfirmDialog } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { accountStore, useAccount, useSignedIn } from "@/features/account/store";

import { hasUnsavedDraft, useHasUnsavedDraft } from "./drafts";

/** How long a press may take before the row says that it is at it. */
const MOMENT = 400;

/** How often a newer page from elsewhere has cost a change here: gone is gone, whatever is saved after it. */
const conflicts = (): number => {
  const now = accountStore.getSnapshot();
  return now.status === "signedIn" ? (now.conflicts ?? 0) : 0;
};

/** The kit's dialog, from the row in Settings: it comes with that screen, not with every page of the dashboard. */
type Dialog = typeof ConfirmDialog;

const LogOut = createContext<{ busy: boolean; press: (dialog: Dialog) => void }>({ busy: false, press: () => undefined });

/**
 * "Abmelden" for the row in Settings: what a press does, and whether one is taking its time. The row hands over the dialog of
 * its question: where the row stands it is loaded, so no line is needed for it any more, on whatever screen it is asked.
 */
export const useLogOut = () => useContext(LogOut);

/**
 * Logging out, as the team area does it (features/admin/shell.tsx): what waits is saved first, and what cannot be saved in
 * time is asked about before the session ends. While the question stands the store keeps trying, and once everything is
 * saved there is nothing left to ask. A legal notice typed and not saved is asked about too; only its form can save it.
 * Above the screens: whoever has left Settings by then is asked where they are. The demo ends at once, as it always has.
 */
export function LogOutProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("app");
  const { account } = useSignedIn();
  const snapshot = useAccount();
  const draft = useHasUnsavedDraft(account.id);
  const [step, setStep] = useState<"here" | "leaving" | "asking">("here");
  const [slow, setSlow] = useState(false);
  /** `conflicts` at the press. */
  const [before, setBefore] = useState(0);
  const [Question, setQuestion] = useState<Dialog | null>(null);

  const leave = (options?: { giveUp: boolean }) => {
    setStep("leaving");
    accountStore.logOut(options);
  };
  const press = async (dialog: Dialog) => {
    // One press is enough: the row stays where it is, and a second one asks for nothing more.
    if (step !== "here") return;
    setQuestion(() => dialog);
    setSlow(false);
    setBefore(conflicts());
    setStep("leaving");
    const stored = await accountStore.storedInTime();
    if (stored && (accountStore.demo || !hasUnsavedDraft(account.id))) leave();
    else setStep("asking");
  };

  useEffect(() => {
    if (step !== "leaving") return;
    const timer = window.setTimeout(() => setSlow(true), MOMENT);
    return () => window.clearTimeout(timer);
  }, [step]);

  const kept = snapshot.status === "signedIn" && (snapshot.conflicts ?? 0) === before;
  const mayStillSave = !draft && kept && !snapshot.syncError;
  /** A save whose answer is slow or lost may have arrived: nobody here knows, and the words say so. Without a line none has. */
  const maybe = mayStillSave && (snapshot.sync !== "error" || snapshot.mayHaveArrived);
  /** A newer page from elsewhere took the place of the change: nothing waits any more, and staying does not bring it back. */
  const lost = !draft && !kept && snapshot.status === "signedIn" && snapshot.sync === "saved";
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

  return (
    <LogOut value={{ busy: step === "leaving" && slow, press: (dialog) => void press(dialog) }}>
      {children}
      {Question ? (
        <Question
          console
          open={step === "asking"}
          onOpenChange={(open) => {
            if (!open) setStep((now) => (now === "asking" ? "here" : now));
          }}
          title={maybe ? t("settings.logoutAsk.maybeTitle") : t("settings.logoutAsk.title")}
          description={
            <>
              {lost ? t("sync.conflict.body") : maybe ? t("settings.logoutAsk.maybe") : t("settings.logoutAsk.body")}{" "}
              {mayStillSave ? t("settings.logoutAsk.trying") : null}
            </>
          }
          confirmLabel={t("settings.logoutAsk.confirm")}
          cancelLabel={t("settings.logoutAsk.stay")}
          onConfirm={() => leave({ giveUp: true })}
        />
      ) : null}
    </LogOut>
  );
}
