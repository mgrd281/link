"use client";

import { ChevronDown } from "lucide-react";
import { forwardRef, useId, type ForwardedRef, type ReactNode, type SelectHTMLAttributes } from "react";

import { describeField, fieldFrame, FieldShell, type FieldTone } from "./field-shell";
import { Icon } from "./icon";
import { cn } from "./lib/cn";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean | undefined;
  /** The option's own language (e.g. "ar" for "العربية"), so a screen reader reads it in that voice. */
  lang?: string | undefined;
}

export interface SelectProps<T extends string> extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "defaultValue" | "onChange" | "size" | "children"> {
  label: string;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean | undefined;
  value: T | "";
  onValueChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  /** A first, empty choice ("Alle Rollen"), shown while nothing is chosen. */
  placeholder?: string | undefined;
  hint?: ReactNode;
  /** Error message. Says what happened and how to fix it (brand §2). */
  error?: string | undefined;
  /**
   * "md": 40 px (dense lists, the team console on laptops); "lg": 48 px; "auto": 48 px on touch screens
   * and 40 px with a mouse on wide screens, the words at 16 px on both, like `TextField` (a form's fields are one size).
   */
  size?: "md" | "lg" | "auto";
  /** "creator": on a creator's page, in the creator's roles (ADR 0127), as `TextField`'s. */
  tone?: FieldTone | undefined;
}

/**
 * A select: the system's own list (the native picker on iOS and Android, the keyboard and screen
 * reader behaviour every browser already has), framed like a text field with Linkyo's chevron. One
 * component for the dashboard and the team console instead of unstyled `<select>`s (A-12).
 * Right to left it follows the page: the chevron sits at the end, the text at the start.
 */
function SelectInner<T extends string>(
  { label, hideLabel = false, value, onValueChange, options, placeholder, hint, error, size = "md", tone = "default", className, id, disabled, ...props }: SelectProps<T>,
  ref: ForwardedRef<HTMLSelectElement>,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const { describedBy } = describeField(selectId, { hint, error });
  const creator = tone === "creator";
  return (
    <FieldShell id={selectId} label={label} hideLabel={hideLabel} hint={hint} error={error} tone={tone} className={cn("min-w-0", className)}>
      <div className={cn("relative grid", disabled && "opacity-disabled")}>
        <select
          ref={ref}
          id={selectId}
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => onValueChange(event.target.value as T)}
          className={cn(
            // 16 px text from touch screens up: iOS zooms into a smaller select when it is focused.
            "min-w-0 cursor-pointer appearance-none truncate border text-start outline-none",
            creator ? "" : "rounded-md text-fg",
            "transition-[border-color,background-color] duration-micro ease-standard",
            "focus-visible:focus-field disabled:cursor-not-allowed",
            fieldFrame({ tone, error: Boolean(error), within: false }),
            size === "md" && "h-control-md ps-3 pe-10 text-small pointer-coarse:text-body",
            size === "lg" && "h-control-lg ps-4 pe-10 text-body",
            size === "auto" && "h-control-lg ps-4 pe-10 text-body lg:pointer-fine:h-control-md lg:pointer-fine:ps-3",
            value === "" && (creator ? "text-creator-fg-muted" : "text-fg-secondary"),
          )}
          {...props}
        >
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled} lang={option.lang}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon icon={ChevronDown} size="sm" className={cn("pointer-events-none absolute inset-y-0 end-3 my-auto", creator ? "text-creator-fg-muted" : "text-fg-tertiary")} />
      </div>
    </FieldShell>
  );
}

export const Select = forwardRef(SelectInner) as <T extends string>(
  props: SelectProps<T> & { ref?: ForwardedRef<HTMLSelectElement> },
) => ReturnType<typeof SelectInner>;
