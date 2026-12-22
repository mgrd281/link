"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState, type ReactNode } from "react";

import { CodeField } from "@/features/account/auth/code-step";

import { isolate } from "../bidi";
import type { CodeError } from "./client";
import { endSession } from "./flow";

const LENGTH = 6;

/** The words for why a code or a set-up did not work: ours, or the ones the sign-in and the gate already have. */
export function useCodeWords(): (error: CodeError) => string {
  const t = useTranslations("admin.mfa.errors");
  const auth = useTranslations("auth.errors");
  const gate = useTranslations("admin.gate");
  return (error) => (error === "tooMany" ? auth("tooManyAttempts") : error === "network" ? gate("network") : t(error));
}

export interface CodeEntry {
  /** The id of the input, for focus. */
  id: string;
  field: ReactNode;
  busy: boolean;
  submit: () => void;
}

/**
 * The six boxes for a code from the authenticator app, on the gate's cards and in the step-up dialog. They send
 * themselves once six digits are in (once per code, so a wrong one is not sent twice). `check` answers null when the
 * code was right: whoever shows the boxes then goes on.
 */
export function useCodeEntry(check: (code: string) => Promise<CodeError | null>, describedBy?: string): CodeEntry {
  const t = useTranslations("admin.mfa");
  const words = useCodeWords();
  const id = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<CodeError | null>(null);
  const [busy, setBusy] = useState(false);
  const tried = useRef("");

  const focus = () => document.getElementById(id)?.focus();
  const send = async (value: string) => {
    if (busy) return;
    if (value.length !== LENGTH) {
      setError("wrong");
      focus();
      return;
    }
    tried.current = value;
    setBusy(true);
    setError(null);
    const answer = await check(value);
    if (answer === "session") {
      // Still busy: the sign-in takes over.
      endSession(t("errors.session"));
      return;
    }
    setBusy(false);
    if (answer === null) return;
    setError(answer);
    // Without an answer the code may be right: it stays, and the button sends it again.
    if (answer !== "network") setCode("");
    focus();
  };

  return {
    id,
    busy,
    submit: () => void send(code),
    // The error is read out when it appears: focus is already in the field.
    field: (
      <div aria-live="polite">
        <CodeField
          id={id}
          label={t.markup("code.label", { bdi: isolate })}
          value={code}
          onValue={(value) => {
            if (busy) return;
            setCode(value);
            if (error) setError(null);
            if (value.length === LENGTH && value !== tried.current) void send(value);
          }}
          // "off" speaks of setting up and of "later": here the code just did not work.
          error={error ? words(error === "off" ? "failed" : error) : null}
          describedBy={describedBy}
        />
      </div>
    ),
  };
}
