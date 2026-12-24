"use client";

import { isKitEmail } from "@linkyo/blocks/rules";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { focusFirstInvalid } from "../disclosure";

/*
 * What the kit's sheets and its contact fields share about errors, without the schema (ADR 0137): the contact fields stand on
 * the screen itself, the rest of the checks (./validate-kit.ts, with Zod) comes with the sheets.
 */

/** An error key as words: "mediaKit.*" under app.mediaKit.errors, the rest under app.errors. */
export function useKitErrorText() {
  const tErr = useTranslations("app.errors");
  const tKit = useTranslations("app.mediaKit.errors");
  return (key: string | undefined): string | undefined => {
    if (!key) return undefined;
    return key.startsWith("mediaKit.") ? tKit(key.slice("mediaKit.".length) as "count") : tErr(key as "required");
  };
}

/**
 * After a save that needs fixes, the first field to fix takes focus once it shows its error (the edit sheet's rule),
 * opening "More options" first when it is folded in there (`focusFirstInvalid`, the profile sheet's rule).
 */
export function useFocusFirstError(tries: number) {
  useEffect(() => {
    if (tries > 0) focusFirstInvalid();
  }, [tries]);
}

/** The business e-mail as typed: fine when empty (the page's own is used) or well formed; else the error to show. */
export const contactEmailError = (typed: string): string | null => (typed.trim() === "" || isKitEmail(typed.trim()) ? null : "invalidEmail");
