import { tokens } from "@linkyo/tokens";
import { toast } from "@linkyo/ui";

import { accountStore } from "@/features/account/store";

import { liveTeam, refreshLive } from "../live";
import { register, verifyCode, type CodeError } from "./client";
import { gateStep } from "./gate-step";

/** Where a code leads: into the team area, to a new sign-in with the code from the mailbox, or to a word on the card. */
export type CodeOutcome = "open" | "mail" | CodeError;

const isOpen = () => {
  const team = liveTeam();
  return team.status === "ready" && gateStep(team.mfa, false) === "open";
};

/**
 * The check behind the six boxes of one card: the code at Supabase, then (`registers`) the factor as the member's own,
 * then a new look at who this is, which opens the team area. It remembers how far it got, so a member whose network
 * breaks after a right code only presses the button again.
 */
export function codeCheck(factor: string, registers: boolean): (code: string) => Promise<CodeOutcome> {
  let accepted = false;
  return async (code) => {
    if (!accepted) {
      const answer = await verifyCode(factor, code);
      if (!answer.ok) {
        // The factor may be gone, or another one confirmed meanwhile: then the gate shows another card.
        if (answer.error === "failed" || answer.error === "blocked") await refreshLive();
        return answer.error;
      }
      accepted = true;
    }
    if (registers) {
      const answer = await register(factor);
      if (!answer.ok) {
        if (answer.error === "network") return "network";
        accepted = false;
        await refreshLive();
        return answer.error === "reset" ? "blocked" : answer.error;
      }
    }
    if (!(await refreshLive())) return "network";
    if (isOpen()) return "open";
    accepted = false;
    return "failed";
  };
}

/** The session is over at Supabase: sign out here as well (the gate then leads to the sign-in) and say why. */
export function endSession(words: string): void {
  const close = toast({ title: words, tone: "danger" });
  // The sign-in page shows no toasts: one left open there would come back after the next sign-in, when it is wrong.
  setTimeout(close, tokens.motion.delay.toast);
  accountStore.logOut();
}
