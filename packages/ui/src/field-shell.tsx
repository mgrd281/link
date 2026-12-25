import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Icon } from "./icon";
import { cn } from "./lib/cn";

/** Where a field is drawn: product screens (the default) or a creator's page, in the creator's own roles (ADR 0127). */
export type FieldTone = "default" | "creator";

export interface FieldMessageProps {
  /** A line under the field that says what to type. An error takes its place. */
  hint?: ReactNode;
  /**
   * Error message. Says what happened and how to fix it (brand §2). Rich text is allowed, e.g. an example value in a
   * left-to-right <bdi> inside an Arabic sentence.
   */
  error?: ReactNode;
  /**
   * A line that follows what is typed ("Shown as 83.1K"): part of the field's description, outside the live
   * message, so it is not read out on every keystroke. An error takes its place.
   */
  note?: ReactNode;
  /**
   * Keep the message mounted even with no hint or error, so an error that appears later is announced (it is a
   * polite live region).
   */
  live?: boolean | undefined;
}

/** The ids a field's control points at, and which of the message parts are there. */
export interface FieldDescription {
  messageId: string;
  noteId: string;
  hasMessage: boolean;
  showNote: boolean;
  /** The control's `aria-describedby`: the live message, then the note. */
  describedBy: string | undefined;
}

/** What a field with this id and these messages describes itself with (`FieldShell` renders the same parts). */
export function describeField(id: string, { hint, error, note, live = false }: FieldMessageProps): FieldDescription {
  const messageId = `${id}-message`;
  const noteId = `${id}-note`;
  const hasMessage = live || hint !== undefined || (error !== undefined && error !== null);
  const showNote = note !== undefined && note !== null && !error;
  const describedBy = [hasMessage ? messageId : null, showNote ? noteId : null].filter(Boolean).join(" ") || undefined;
  return { messageId, noteId, hasMessage, showNote, describedBy };
}

export interface FieldShellProps extends FieldMessageProps {
  /** The control's id: the label points at it, and the message ids are made from it. */
  id: string;
  label: ReactNode;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean | undefined;
  /** Something at the end of the label's line (a text area's count). Hidden from screen readers. */
  labelEnd?: ReactNode;
  /** Words read inside the live message after the hint or error (a text area's "limit reached"), for screen readers only. */
  announce?: ReactNode;
  tone?: FieldTone | undefined;
  className?: string | undefined;
  /** The control, framed by the caller. */
  children: ReactNode;
}

/**
 * The parts every field shares: a label, the control, one live message for the hint and the error, and an optional
 * note. `TextField`, `Select` and `TextArea` are built on it; a new kind of field takes it too, so the label, the
 * error's glyph and the live region behave alike everywhere. The control sets its own `aria-describedby` from
 * `describeField()` with the same id and messages.
 *
 * One message element holds the hint and the error, so the field's description is always the same element and a
 * change is announced; empty, it takes no space inside the column. An error is never colour alone: it carries a glyph
 * and words. With `tone="creator"` the words take the creator's roles: label `creator-fg`, hint `creator-fg-muted`, and
 * the error `creator-fg` with its glyph (a creator theme has no danger colour that is sure to read on its surface).
 */
export function FieldShell({ id, label, hideLabel = false, labelEnd, hint, error, note, live, announce, tone = "default", className, children }: FieldShellProps) {
  const { messageId, noteId, hasMessage, showNote } = describeField(id, { hint, error, note, live });
  const creator = tone === "creator";
  const labelElement = (
    <label htmlFor={id} className={cn("text-small font-medium", creator ? "text-creator-fg" : "text-fg", hideLabel && "sr-only")}>
      {label}
    </label>
  );
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {labelEnd ? (
        <div className="flex items-baseline justify-between gap-2">
          {labelElement}
          {/* A flex box, or its line would be the page's 24 px and push the field down when a count appears. */}
          <span aria-hidden className="flex">
            {labelEnd}
          </span>
        </div>
      ) : (
        labelElement
      )}
      {children}
      {hasMessage ? (
        <div id={messageId} aria-live="polite" className="text-small empty:-mt-2">
          {error ? (
            <span className={cn("flex items-start gap-2", creator ? "font-medium text-creator-fg" : "text-danger-strong")}>
              <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
              {/* One flex item for the whole message, so rich text (a <bdi> in a sentence) flows inline with it. */}
              <span className="min-w-0">{error}</span>
            </span>
          ) : hint ? (
            <span className={cn("block font-regular", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>{hint}</span>
          ) : null}
          {announce ? <span className="sr-only">{announce}</span> : null}
        </div>
      ) : null}
      {showNote ? (
        <p id={noteId} className={cn("text-small font-regular", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The frame of a field's box in each tone, at rest, hovered, focused and invalid. Product fields are framed in
 * `line-input` (3:1, WCAG 1.4.11); creator fields in `creator-line-strong` (3:1 on the creator's surface, the palette
 * guarantee), with focus and an error in `creator-fg` (an error also says so in words, with a glyph).
 * `within`: the frame wraps the control (TextField), so it reacts to focus inside it; otherwise the control is the frame.
 */
export function fieldFrame({ tone = "default", error, within }: { tone?: FieldTone | undefined; error?: boolean | undefined; within: boolean }): string {
  const focus = within ? "focus-within:border-focus" : "focus-visible:border-focus";
  if (tone === "creator") {
    return cn(
      "rounded-creator-button bg-creator-surface text-creator-fg [--color-focus:var(--creator-fg)]",
      error ? "border-creator-fg" : "border-creator-line-strong hover:border-creator-fg-muted",
      focus,
    );
  }
  return error
    ? cn("border-danger-strong bg-danger-subtle [--color-focus:var(--color-danger-strong)]", within ? "focus-within:border-danger-strong" : "focus-visible:border-danger-strong")
    : cn("border-line-input bg-surface-elevated hover:border-fg-tertiary", focus);
}
