"use client";

import { cn, Icon, Switch, TextField, type TextFieldProps } from "@linkyo/ui";
import { ChevronDown, CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, type ReactNode, type TextareaHTMLAttributes } from "react";

import { haptic } from "@/lib/haptics";

/*
 * The dashboard's plain fields: a section, a text field, a text area, a select and a switch row. They live apart from
 * form.tsx's pictures and repeaters, so a screen with only fields (Buchungen's sheets and panes) loads no block schema
 * with them; form.tsx re-exports them for everything else.
 */

/** A form section with a small heading (forms read top to bottom, one column — brand §5). */
export function FormSection({ title, description, children, className }: { title?: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn("grid min-w-0 grid-cols-1 gap-4", className)}>
      {title ? (
        <legend className="mb-4 grid gap-1">
          <span className="text-body font-semibold">{title}</span>
          {description ? <span className="text-small text-fg-secondary">{description}</span> : null}
        </legend>
      ) : null}
      {children}
    </fieldset>
  );
}

export type TextProps = Omit<TextFieldProps, "value" | "onChange"> & { value: string; onValue: (value: string) => void };

/**
 * Dashboard fields are outlined (a 3:1 frame, WCAG 1.4.11), 48 px on touch screens and 40 px with a
 * mouse on wide screens, with 16 px text so iOS does not zoom in. Their message is a polite live
 * region from the start, so an error that appears later is read out. Callers can still ask for another look.
 */
export function TextInput({ value, onValue, variant = "outline", size = "auto", live = true, ...props }: TextProps) {
  return <TextField {...props} variant={variant} size={size} live={live} value={value} onChange={(event) => onValue(event.target.value)} />;
}

/** Rows a text area shows: what is written plus an empty line, between `rows` and eight (then it scrolls). */
const MAX_ROWS = 8;

export function TextArea({
  label,
  value,
  onValue,
  max,
  hint,
  error,
  live = true,
  rows = 3,
  count = false,
  mono = false,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "className"> & {
  label: string;
  value: string;
  onValue: (value: string) => void;
  max: number;
  hint?: string | undefined;
  error?: string | undefined;
  /** Keep the message mounted (a polite live region) even with no hint or error, as `TextField` does. */
  live?: boolean | undefined;
  /** Show the count from the first character, where the limit is part of the task ("in one sentence"). */
  count?: boolean | undefined;
  /** Code: the monospace face, left to right in every language, no wrapping of long lines. */
  mono?: boolean | undefined;
}) {
  const t = useTranslations("app.form");
  const id = useId();
  const messageId = `${id}-message`;
  const hasMessage = live || hint !== undefined || error !== undefined;
  const lines = value.split("\n").length;
  const full = value.length >= max;
  return (
    <div className="grid grid-cols-1 gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-small font-medium text-fg">
          {label}
        </label>
        {/* The count only shows near the limit; the limit itself is read out below. */}
        {value.length >= max * 0.8 || (count && value.length > 0) ? (
          <span className={cn("text-caption tabular-nums", full ? "text-danger-strong" : "text-fg-tertiary")} aria-hidden>
            {value.length}/{max}
          </span>
        ) : null}
      </div>
      <textarea
        id={id}
        rows={Math.min(MAX_ROWS, Math.max(rows, lines + 1))}
        value={value}
        maxLength={max}
        onChange={(event) => onValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={hasMessage ? messageId : undefined}
        // Text runs in its own direction (a German bio on an Arabic page reads left to right); an empty
        // field follows the page, so the placeholder and the caret start on the page's side.
        dir={mono ? "ltr" : value ? "auto" : undefined}
        wrap={mono ? "off" : undefined}
        spellCheck={mono ? false : undefined}
        className={cn(
          // Outlined like the text fields above it (see TextInput); it grows with its text instead of a resize handle.
          "w-full min-w-0 resize-none rounded-md border px-4 py-3 text-start text-body text-fg outline-none transition-[border-color,background-color] duration-micro ease-standard lg:pointer-fine:px-3 lg:pointer-fine:py-2",
          mono && "font-mono text-small",
          "focus-visible:focus-field placeholder:text-fg-tertiary",
          error
            ? "border-danger-strong bg-danger-subtle focus-visible:border-danger-strong [--color-focus:var(--color-danger-strong)]"
            : "border-line-input bg-surface-elevated hover:border-fg-tertiary focus-visible:border-focus",
        )}
        {...props}
      />
      {hasMessage ? (
        <div id={messageId} aria-live="polite" className="text-small empty:-mt-2">
          {error ? (
            <span className="flex items-start gap-2 text-danger-strong">
              <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
              {error}
            </span>
          ) : hint ? (
            <span className="block font-regular text-fg-secondary">{hint}</span>
          ) : null}
          {full ? <span className="sr-only">{t("limit")}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  onValue,
  options,
  className,
  error,
}: {
  label: string;
  value: T;
  onValue: (value: T) => void;
  options: readonly { value: T; label: string }[];
  className?: string | undefined;
  /** Said under the field, as a text field's (a choice still to make). */
  error?: string | undefined;
}) {
  const id = useId();
  const messageId = `${id}-message`;
  return (
    <div className={cn("grid grid-cols-1 gap-2", className)}>
      <label htmlFor={id} className="text-small font-medium text-fg">
        {label}
      </label>
      {/* The real select (the system's own list on iOS and macOS), framed like a text field, with our chevron. */}
      <div className="relative grid">
        <select
          id={id}
          value={value}
          onChange={(event) => onValue(event.target.value as T)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          className={cn(
            "h-control-lg w-full min-w-0 appearance-none rounded-md border ps-4 pe-10 text-body text-fg outline-none transition-[border-color,background-color] duration-micro ease-standard focus-visible:focus-field lg:pointer-fine:h-control-md lg:pointer-fine:ps-3",
            error
              ? "border-danger-strong bg-danger-subtle focus-visible:border-danger-strong [--color-focus:var(--color-danger-strong)]"
              : "border-line-input bg-surface-elevated hover:border-fg-tertiary focus-visible:border-focus",
          )}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon icon={ChevronDown} size="sm" className="pointer-events-none absolute inset-y-0 end-3 my-auto text-fg-tertiary" />
      </div>
      {error ? (
        <p id={messageId} className="flex items-start gap-2 text-small text-danger-strong">
          <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  onChecked,
  disabled = false,
}: {
  label: string;
  description?: string | undefined;
  checked: boolean;
  onChecked: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border border-line bg-surface p-3">
      <label htmlFor={id} className="grid grid-cols-1 gap-0.5">
        <span className="text-small font-medium">{label}</span>
        {description ? <span className="text-caption text-fg-secondary">{description}</span> : null}
      </label>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(value) => {
          haptic();
          onChecked(value);
        }}
        disabled={disabled}
      />
    </div>
  );
}
