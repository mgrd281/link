"use client";

import type { LucideIcon } from "lucide-react";
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";

import { describeField, fieldFrame, FieldShell, type FieldTone } from "./field-shell";
import { Icon } from "./icon";
import { cn } from "./lib/cn";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean | undefined;
  hint?: ReactNode;
  /**
   * A line under the field that follows what is typed ("Shown as 83.1K"). It is part of the field's description,
   * read when the field is focused, but it sits outside the live message, so it is not read out on every keystroke.
   * An error takes its place.
   */
  note?: ReactNode;
  /**
   * Error message. Says what happened and how to fix it (brand §2). Rich text is allowed, e.g. an example value in a
   * left-to-right <bdi> inside an Arabic sentence.
   */
  error?: ReactNode;
  icon?: LucideIcon | undefined;
  /** Text before the value inside the box, e.g. "linkyo.app/". */
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Lay the box out left-to-right in every language (addresses, emails, URLs). */
  ltr?: boolean | undefined;
  /**
   * "auto": 48 px on touch screens, 40 px with a mouse on wide screens (the dashboard's density), with
   * 16 px text so iOS does not zoom into the field.
   */
  size?: "md" | "lg" | "xl" | "auto";
  /**
   * "filled": a soft teal-50 box (sign-up and sign-in); "outline": dashboard, welcome and admin. Both are framed at rest
   * in the fields' border (`line-input`, at least 3:1 against the page in light and dark, WCAG 1.4.11; ADR 0007).
   */
  variant?: "outline" | "filled";
  /**
   * Keep the message container mounted even with no hint or error, so an error that appears later is
   * announced (it is a polite live region).
   */
  live?: boolean | undefined;
  /**
   * "creator": on a creator's page, in the creator's roles (ADR 0127): framed in `creator-line-strong` on
   * `creator-surface`, `creator-fg` text, the creator's button radius. `variant` does not apply there.
   */
  tone?: FieldTone | undefined;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hideLabel = false, hint, note, error, icon, leading, trailing, ltr = false, size = "md", variant = "outline", live = false, tone = "default", className, id, disabled, ...props },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const { describedBy } = describeField(inputId, { hint, error, note, live });
  const creator = tone === "creator";
  // Free text runs in its own direction: a German name on an Arabic page reads left to right, with its
  // full stop at the end. An empty field follows the page (placeholder and caret on the page's side).
  // Left-to-right boxes, and dates, times and numbers (the browser lays those out), keep their direction.
  const freeText = props.type === undefined || props.type === "text" || props.type === "search";
  const textDir = !ltr && freeText && typeof props.value === "string" && props.value ? "auto" : undefined;

  return (
    <FieldShell id={inputId} label={label} hideLabel={hideLabel} hint={hint} error={error} note={note} live={live} tone={tone} className={className}>
      <div
        dir={ltr ? "ltr" : undefined}
        className={cn(
          "group/field flex items-center gap-2 border",
          !creator && "text-fg",
          "transition-[border-color,background-color] duration-micro ease-standard",
          // An invalid field is framed in red whatever its variant (the variant's own border and fill
          // would hide it), and its focus frame turns red too, so focus never covers the error.
          creator || error || variant === "outline"
            ? cn(!creator && (variant === "outline" ? "rounded-md" : "rounded-lg"), fieldFrame({ tone, error: Boolean(error), within: true }))
            : "rounded-lg border-line-input bg-canvas-muted hover:border-fg-tertiary focus-within:border-focus focus-within:bg-surface-elevated",
          "focus-within:focus-field",
          size === "md" && "h-control-md px-3",
          size === "lg" && "h-control-lg px-4",
          size === "xl" && "h-control-xl px-4 text-body-lg",
          size === "auto" && "h-control-lg px-4 text-body lg:pointer-fine:h-control-md lg:pointer-fine:px-3",
          disabled && "opacity-disabled",
        )}
      >
        {icon ? <Icon icon={icon} size={size === "md" ? "sm" : "md"} className={creator ? "text-creator-fg-muted" : "text-fg-tertiary"} /> : null}
        {leading ? <span className={cn("-me-2 shrink-0 select-none", creator ? "text-creator-fg-muted" : "text-fg-tertiary")}>{leading}</span> : null}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          dir={textDir}
          // `w-0`: the field takes its width from its row, never from the input's own default width (20 characters
          // of the first face in the stack, which in Arabic is Plex and wide enough to push a phone sideways).
          className={cn(
            "h-full w-0 min-w-0 flex-1 bg-transparent text-start text-inherit outline-none disabled:cursor-not-allowed",
            creator ? "placeholder:text-creator-fg-muted" : "placeholder:text-fg-tertiary",
          )}
          {...props}
        />
        {trailing}
      </div>
    </FieldShell>
  );
});
