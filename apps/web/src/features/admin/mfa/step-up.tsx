"use client";

import { refreshLive } from "../live";
import type { MfaRefusal } from "./answers";
import { askAgain } from "./skip";

/*
 * The step-up (H2.1): an action that moves money, deletes an account or changes rights needs a code typed in the last
 * ten minutes. The database refuses it with `linkyo:stepUpRequired` before it reads or changes anything; the console
 * then asks for the code (step-up-host.tsx draws the dialog) and runs the same action once more.
 */

/** What an action answers when the member closed the code dialog, or the gate took over: say nothing more. */
export const STEP_UP_CANCELLED = "stepUpCancelled";
export type StepUpCancelled = typeof STEP_UP_CANCELLED;

/** `quiet`: closing the dialog says nothing, because the caller has the truer word (askStepUp). */
export interface AskOptions {
  quiet?: boolean;
}

interface Ask {
  quiet: boolean;
  answer: Promise<boolean>;
  resolve: (passed: boolean) => void;
}
let open: Ask | null = null;
const hosts = new Set<() => void>();
function show(next: Ask | null) {
  open = next;
  for (const host of [...hosts]) host();
}

/** The one open question, for the dialog that answers it (`StepUpHost`). */
export const stepUpAsk = {
  subscribe: (host: () => void): (() => void) => {
    hosts.add(host);
    return () => {
      hosts.delete(host);
      // The dialog is gone (the gate took over, another area opened): nobody can answer any more.
      if (hosts.size === 0) stepUpAsk.answer(false);
    };
  },
  get: (): boolean => open !== null,
  /** Whether closing it goes without "Nichts geändert.". */
  quiet: (): boolean => open?.quiet ?? false,
  answer: (passed: boolean): void => {
    const asked = open;
    if (!asked) return;
    show(null);
    asked.resolve(passed);
  },
};

/**
 * Asks the member for a fresh code; true once the database's next check will find it. Two actions share one question.
 * `quiet` is for an action that follows a change already made: a closed dialog would say "Nichts geändert." while the
 * account *is* suspended, so its caller says what stays (features/admin/bookings/actions.ts). A question that a normal
 * action shares is not quiet: that one has nobody else to say it.
 */
export function askStepUp({ quiet = false }: AskOptions = {}): Promise<boolean> {
  if (hosts.size === 0) return Promise.resolve(false);
  if (open) {
    open.quiet &&= quiet;
    return open.answer;
  }
  let resolve: Ask["resolve"] = () => undefined;
  const answer = new Promise<boolean>((settle) => {
    resolve = settle;
  });
  show({ quiet, answer, resolve });
  return answer;
}

let returning: Promise<unknown> | null = null;

/** A call refused for want of the second step at all: the skip ends and the gate takes over. */
export async function backToGate(): Promise<void> {
  askAgain();
  // A screen's reads are refused together: one look at who this is serves them all.
  returning ??= refreshLive().finally(() => {
    returning = null;
  });
  await returning;
}

/**
 * Runs an action; if the database wants a fresh code, asks for it and runs the action once more. Whatever the second
 * run answers counts: a second refusal is an error, never a loop. Running again is safe, because the first refusal came
 * before anything was read or changed, and Stripe's idempotency keys stay the same.
 */
export async function withStepUp<T>(run: () => Promise<T>, refused: (answer: T) => MfaRefusal | null, options?: AskOptions): Promise<T | StepUpCancelled> {
  let answer = await run();
  if (refused(answer) === "stepUpRequired") {
    if (!(await askStepUp(options))) return STEP_UP_CANCELLED;
    answer = await run();
  }
  if (refused(answer) !== "mfaRequired") return answer;
  await backToGate();
  return STEP_UP_CANCELLED;
}
