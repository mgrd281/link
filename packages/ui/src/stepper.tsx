import type { MouseEventHandler, ReactNode } from "react";

import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";

export interface StepperProps {
  /** The list's name ("Fortschritt"). */
  label: string;
  /** The steps' labels, in order ("Leistung", "Zeit", "Angaben"). Labels only: no numbers, no links. */
  steps: readonly string[];
  /** The current step, from 0. Every step before it is done. */
  current: number;
  /** The word read after a done step's label ("erledigt"). */
  doneLabel: string;
  /** "creator": on a creator's page, in the creator's roles (ADR 0127). */
  tone?: "default" | "creator" | undefined;
  className?: string | undefined;
}

/**
 * Where a visitor is in a few steps (ADR 0110 §8 and §18; ADR 0127, D2.2): an `<ol>` with `aria-current="step"`,
 * labels only, always every step (a skipped one shows as done; steps are never renumbered). A done step carries a check
 * glyph and its word for screen readers; the current one a 2 px ring and a semibold label; the ones ahead a 1 px ring
 * and quiet text. So the state never rests on colour, and forced colours keep the rings and the check. The chosen item
 * and its "Ändern" never sit inside the list: they are a `SelectionSummary` under it. Narrower than 360 px (`xs`) only
 * the current step shows its label beside the marks ("Leistung" would run into the line at 320 px in German); with four
 * steps or more ("Buchungen einrichten"), narrower than 640 px (`sm`), as "Leistung Ort Zeiten Rechtliches" needs some
 * 380 px. The others keep theirs for screen readers. A step never gets narrower than its mark, its label and a short
 * line (`min-w-min`): a label that does not fit pushes the lines shorter and never runs into the next mark.
 */
export function Stepper({ label, steps, current, doneLabel, tone = "default", className }: StepperProps) {
  const creator = tone === "creator";
  // Labels only for the current step below this width (see above).
  const hidden = steps.length > 3 ? "max-sm:sr-only" : "max-xs:sr-only";
  return (
    <ol aria-label={label} className={cn("flex min-w-0 items-center gap-2", creator ? "text-creator-fg" : "text-fg", className)}>
      {steps.map((step, index) => {
        const done = index < current;
        const isCurrent = index === current;
        return (
          <li key={step} aria-current={isCurrent ? "step" : undefined} className={cn("flex min-w-min items-center gap-2", index < steps.length - 1 && "flex-1")}>
            <span
              aria-hidden
              className={cn(
                "flex size-icon-md shrink-0 items-center justify-center rounded-full",
                done
                  ? creator
                    ? "border border-creator-accent-edge bg-creator-accent text-creator-accent-fg"
                    : "border border-primary bg-primary text-primary-fg"
                  : isCurrent
                    ? cn("border-emphasis", creator ? "border-creator-fg" : "border-fg")
                    : cn("border", creator ? "border-creator-line-strong" : "border-line-input"),
              )}
            >
              {done ? <Icon icon={icons.confirm} size="xs" strong /> : null}
            </span>
            <span
              className={cn(
                "min-w-0 text-small",
                !isCurrent && hidden,
                isCurrent ? "font-semibold" : done ? "font-medium" : cn("font-regular", creator ? "text-creator-fg-muted" : "text-fg-secondary"),
              )}
            >
              {step}
              {done ? <span className="sr-only">{` (${doneLabel})`}</span> : null}
            </span>
            {/* The line to the next step: drawn, not read. */}
            {index < steps.length - 1 ? <span aria-hidden className={cn("min-w-2 flex-1 border-t", creator ? "border-creator-line-strong" : "border-line-input")} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

export interface SelectionSummaryProps {
  /** What the line is about, for screen readers ("Gewählt"); drawn for them only. */
  label?: string | undefined;
  /** The chosen item (a service's title): at most two lines. */
  value: ReactNode;
  /** The way back to change it: a link without JavaScript (`href`), or a button (`onClick`). */
  action: {
    label: string;
    /** A fuller name when the drawn word alone is vague ("Leistung ändern" for "Ändern"). */
    accessibleLabel?: string | undefined;
    href?: string | undefined;
    onClick?: MouseEventHandler<HTMLElement> | undefined;
  };
  tone?: "default" | "creator" | undefined;
  className?: string | undefined;
}

/**
 * The chosen item and its "Ändern", on a line of their own under a `Stepper` (ADR 0110 §8): a long title in a step's
 * list would wrap to four lines on a phone and mix directions in Arabic. The title takes at most two lines; the action
 * is a standalone link (bold, with a glyph, no line under it), never part of running text.
 */
export function SelectionSummary({ label, value, action, tone = "default", className }: SelectionSummaryProps) {
  const creator = tone === "creator";
  const actionClass = cn(
    "inline-flex min-h-touch-target shrink-0 items-center gap-1 rounded-sm px-1 text-small font-semibold transition-colors duration-micro motion-reduce:transition-none focus-visible:focus-ring",
    creator ? "text-creator-accent-text hover:text-creator-fg [--color-focus:var(--creator-fg)]" : "text-link hover:text-link-hover",
  );
  const content = (
    <>
      <Icon icon={icons.edit} size="sm" />
      <span>{action.label}</span>
    </>
  );
  return (
    <div className={cn("flex min-w-0 items-center gap-3", creator ? "text-creator-fg" : "text-fg", className)}>
      <p className="line-clamp-2 min-w-0 flex-1 text-small font-medium">
        {label ? <span className="sr-only">{`${label}: `}</span> : null}
        {value}
      </p>
      {action.href !== undefined ? (
        <a href={action.href} onClick={action.onClick} aria-label={action.accessibleLabel} className={actionClass}>
          {content}
        </a>
      ) : (
        <button type="button" onClick={action.onClick} aria-label={action.accessibleLabel} className={actionClass}>
          {content}
        </button>
      )}
    </div>
  );
}
