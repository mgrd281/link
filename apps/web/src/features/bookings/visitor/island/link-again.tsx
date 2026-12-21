"use client";

import { useActionState } from "react";

export interface LinkAgainProps {
  /** `linkAgain` bound to the creator (server/actions.ts). */
  action: (sent: boolean, form: FormData) => Promise<boolean>;
  words: { title: string; label: string; send: string; sent: string };
}

/**
 * "Schon gebucht? Link erneut senden" in the foot (ADR 0110 §8, DG2f): a disclosure with one field. It posts to the
 * flow's server action with and without JavaScript, and answers the same for known and unknown addresses.
 */
export function LinkAgain({ action, words }: LinkAgainProps) {
  const [sent, formAction, pending] = useActionState(action, false);
  return (
    <details className="grid gap-2" open={sent || undefined}>
      <summary className="inline-flex min-h-touch-target cursor-pointer items-center text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none">
        {words.title}
      </summary>
      <form action={formAction} className="grid gap-2 pt-1">
        <label htmlFor="booking-link-email" className="text-small font-medium">
          {words.label}
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="booking-link-email"
            name="email"
            type="email"
            autoComplete="email"
            dir="ltr"
            required
            className="min-h-touch-target min-w-0 flex-1 rounded-creator-button border border-creator-line-strong bg-creator-surface px-3 text-body text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring"
          />
          {/* Busy, not disabled: a disabled button would drop the keyboard's focus to the page while the form is sent. */}
          <button
            type="submit"
            aria-disabled={pending || undefined}
            onClick={(event) => {
              if (pending) event.preventDefault();
            }}
            className="inline-flex min-h-touch-target items-center rounded-creator-button border border-creator-line-strong px-4 text-small font-semibold text-creator-fg hover:bg-creator-surface-2 [--color-focus:var(--creator-fg)] focus-visible:focus-ring aria-disabled:cursor-wait"
          >
            {words.send}
          </button>
        </div>
        <p role="status" className="text-small text-creator-fg-muted">
          {sent ? words.sent : null}
        </p>
      </form>
    </details>
  );
}
