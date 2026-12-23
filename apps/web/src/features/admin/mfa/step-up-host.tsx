"use client";

import { ConfirmDialog, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useSyncExternalStore, type SubmitEvent } from "react";

import { refreshLive, useLiveTeam } from "../live";
import { verifyCode } from "./client";
import { useCodeEntry } from "./code-entry";
import { backToGate, stepUpAsk } from "./step-up";

/** Asks for the code: once in the console (session.tsx), above every screen. */
export function StepUpHost() {
  const asked = useSyncExternalStore(stepUpAsk.subscribe, stepUpAsk.get, () => false);
  const team = useLiveTeam();
  const factor = team.status === "ready" ? (team.mfa?.factor ?? null) : null;
  // Without a factor nobody can type its code: look again who this is, the gate knows the way on.
  const stuck = asked && factor === null;
  useEffect(() => {
    if (!stuck) return;
    stepUpAsk.answer(false);
    void backToGate();
  }, [stuck]);
  return asked && factor !== null ? <StepUpDialog key={factor} factor={factor} /> : null;
}

function StepUpDialog({ factor }: { factor: string }) {
  const t = useTranslations("admin.mfa.stepUp");
  const entry = useCodeEntry(async (code) => {
    const answer = await verifyCode(factor, code);
    if (answer.ok) {
      stepUpAsk.answer(true);
      return null;
    }
    // The session is over: the action is off, the sign-in takes over.
    if (answer.error === "session") stepUpAsk.answer(false);
    // The factor may be gone (a reset meanwhile): then the gate takes over.
    if (answer.error === "failed" || answer.error === "blocked") await refreshLive();
    return answer.error;
  });
  // The kit's confirm button closes its dialog by itself; this one stays open until the code is right.
  const confirming = useRef(false);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (open) return;
        if (confirming.current) {
          confirming.current = false;
          return;
        }
        if (entry.busy) return;
        const quiet = stepUpAsk.quiet();
        stepUpAsk.answer(false);
        if (!quiet) toast({ title: t("cancelled") });
      }}
      title={t("title")}
      description={t("lead")}
      confirmLabel={t("submit")}
      cancelLabel={t("cancel")}
      destructive={false}
      initialFocus="first-field"
      loading={entry.busy}
      onConfirm={() => {
        confirming.current = true;
        entry.submit();
      }}
    >
      <form
        noValidate
        aria-busy={entry.busy}
        onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          entry.submit();
        }}
      >
        {entry.field}
      </form>
    </ConfirmDialog>
  );
}
