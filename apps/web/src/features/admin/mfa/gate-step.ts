import type { MfaState } from "./answers";

/** The card the team area shows before its screens, or "open". */
export type GateStep = "open" | "setup" | "code" | "foreign" | "mail" | "lost";

/**
 * Where a member stands (H2.1). While the second step is no must, every card can be skipped; once it is, only a session
 * of the member's own factor opens the team area. Pure: gate-step.test.ts runs every state through it.
 */
export function gateStep(mfa: MfaState | null, skipped: boolean): GateStep {
  if (mfa === null || mfa.here || (!mfa.required && skipped)) return "open";
  if (mfa.step === "registered") return "code";
  if (mfa.step === "lost") return "lost";
  // Explains first; its button leads to "mail" when the code from the mailbox was not typed in this session.
  if (mfa.step === "none") return "setup";
  return mfa.mailFresh ? "foreign" : "mail";
}
