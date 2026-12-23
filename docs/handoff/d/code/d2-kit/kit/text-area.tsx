"use client";

import { forwardRef, useId, type ReactNode, type TextareaHTMLAttributes } from "react";

import { describeField, fieldFrame, FieldShell, type FieldTone } from "./field-shell";
import { cn } from "./lib/cn";

/** A text area shows at most this many rows by default before it scrolls. */
const MAX_ROWS = 8;

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className"> {
  label: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean | undefined;
  /** The new text, as `Select`'s; `onChange` still gets the event. */
  onValueChange?: ((value: string) => void) | undefined;
  hint?: ReactNode;
  /** Error message. Says what happened and how to fix it (brand §2). */
  error?: string | undefined;
  /** Keep the message mounted (a polite live region) even with no hint or error, as `TextField` does. */
  live?: boolean | undefined;
  /**
   * The count of characters against `maxLength`, at the end of the label's line. It shows near the limit (80 %), or
   * from the first character with `always` (where the limit is part of the task, "in one sentence"). `limitLabel`
   * is read once the limit is reached ("Limit erreicht"). Without `maxLength` there is no count.
   */
  count?: { limitLabel: string; always?: boolean | undefined } | undefined;
  /** Code: the monospace face, left to right in every language, no wrapping of long lines. */
  mono?: boolean | undefined;
  /** The most rows it grows to with its text before it scrolls (8). */
  maxRows?: number | undefined;
  tone?: FieldTone | undefined;
  className?: string | undefined;
}

/**
 * A text area framed like `TextField` (the shared `FieldShell`: label, hint, error, live message). It grows with its
 * text, from `rows` to `maxRows`, instead of a resize handle; a controlled value decides its height, so it never jumps
 * while typing. Text runs in its own direction (a German bio on an Arabic page reads left to right); an empty field
 * follows the page, so the placeholder and the caret start on the page's side.
 */
export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { label, hideLabel = false, hint, error, live = false, count, mono = false, maxRows = MAX_ROWS, rows = 3, tone = "default", className, id, value, defaultValue, maxLength, disabled, onChange, onValueChange, ...props },
  ref,
) {
  const autoId = useId();
  const areaId = id ?? autoId;
  // A count keeps the live message mounted, so reaching the limit is announced.
  const announced = live || count !== undefined;
  const { describedBy } = describeField(areaId, { hint, error, live: announced });
  const creator = tone === "creator";
  const text = typeof value === "string" ? value : typeof defaultValue === "string" ? defaultValue : "";
  const lines = text.split("\n").length;
  const full = maxLength !== undefined && text.length >= maxLength;
  const showCount = count !== undefined && maxLength !== undefined && (text.length >= maxLength * 0.8 || (count.always === true && text.length > 0));
  return (
    <FieldShell
      id={areaId}
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      live={announced}
      tone={tone}
      className={className}
      labelEnd={
        showCount ? (
          <span className={cn("text-caption tabular-nums", full ? (creator ? "font-semibold text-creator-fg" : "text-danger-strong") : creator ? "text-creator-fg-muted" : "text-fg-tertiary")}>
            {text.length}/{maxLength}
          </span>
        ) : undefined
      }
      announce={full && count ? count.limitLabel : undefined}
    >
      <textarea
        ref={ref}
        id={areaId}
        rows={Math.min(maxRows, Math.max(rows, lines + 1))}
        value={value}
        defaultValue={defaultValue}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => {
          onChange?.(event);
          onValueChange?.(event.target.value);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        dir={mono ? "ltr" : text ? "auto" : undefined}
        wrap={mono ? "off" : undefined}
        spellCheck={mono ? false : undefined}
        className={cn(
          "w-full min-w-0 resize-none border px-4 py-3 text-start text-body outline-none transition-[border-color,background-color] duration-micro ease-standard lg:pointer-fine:px-3 lg:pointer-fine:py-2",
          creator ? "placeholder:text-creator-fg-muted" : "rounded-md text-fg placeholder:text-fg-tertiary",
          mono && "font-mono text-small",
          "focus-visible:focus-field disabled:cursor-not-allowed disabled:opacity-disabled",
          fieldFrame({ tone, error: Boolean(error), within: false }),
          // Several lines are a card, not a button: a theme's pill radius would turn the box into a stadium.
          creator && "rounded-creator-card",
        )}
        {...props}
      />
    </FieldShell>
  );
});
