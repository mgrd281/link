"use client";

import { useAccount } from "@/features/account/store";

import { useHasUnsavedDraft } from "../drafts";
import { useSite } from "../site-context";

/*
 * When publishing cannot run (ADR 0098, spec §3.1): a publish saves first, so it cannot work while a save has failed,
 * while the page is too large to save, or while the legal notice has edits that wait for their own save. Every
 * Publish control reads this one answer: the phone bar's slot shows the save status instead, the toolbar's and the
 * strip's buttons, Home's notice and the app's panel stay in place, `aria-disabled`, and say why (`app.save.<reason>`).
 */

/** Why nothing can be published now; the key of its words in `app.save`. */
export type PublishBlock = "unsavedLegal" | "error" | "tooLarge";

/** The reason publishing is blocked now, or null when it can run. The save status's order: the legal notice first. */
export function usePublishBlock(): PublishBlock | null {
  const { save, account } = useSite();
  const unsavedLegal = useHasUnsavedDraft(account.id);
  const snapshot = useAccount();
  if (unsavedLegal) return "unsavedLegal";
  if (save === "saved" || save === "saving") return null;
  return snapshot.status === "signedIn" && snapshot.syncError === "tooLarge" ? "tooLarge" : "error";
}
