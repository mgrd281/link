"use client";

import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";

import { filterCommands, moveActive } from "./command-palette";
import { describeField, fieldFrame, FieldShell, type FieldTone } from "./field-shell";
import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";

export interface ComboboxOption {
  value: string;
  label: string;
  /** More words it is found by (another spelling, the name in another language). */
  keywords?: readonly string[] | undefined;
  /** A short note at the end of the row (a country code). */
  hint?: string | undefined;
}

export interface ComboboxProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  options: readonly ComboboxOption[];
  /** The chosen option's value; undefined while nothing is chosen. */
  value: string | undefined;
  onValueChange: (value: string) => void;
  placeholder?: string | undefined;
  /** Shown in the list when nothing matches ("Nichts gefunden"). */
  emptyLabel: string;
  /** Read out politely as the matches change ("3 Treffer"). */
  resultsLabel: (count: number) => string;
  /** The form field's name: a hidden input carries the chosen value. */
  name?: string | undefined;
  tone?: FieldTone | undefined;
  id?: string | undefined;
  className?: string | undefined;
}

/**
 * A text field with a list of suggestions (WAI-ARIA APG "Editable Combobox With List Autocomplete"; ADR 0127, D2.2).
 * Typing filters the options with the command palette's `filterCommands` (every word must match; a label that starts
 * with the query first) and its `normalizeQuery` (no accents; in Arabic no harakat, one alef, ya and ha, Latin digits).
 *
 * The field keeps the focus: the list's active row is `aria-activedescendant`. Down and Up open the list and move,
 * Enter chooses, Escape closes the list (a second Escape clears what was typed), Tab leaves without choosing. A tap on
 * a row chooses it. The chosen option carries a check glyph and the active row a fill plus a 2 px outline inside its edge,
 * so neither rests on colour. Built on `FieldShell`, so label, hint and error behave as in every field.
 */
export function Combobox({ label, hint, error, options, value, onValueChange, placeholder, emptyLabel, resultsLabel, name, tone = "default", id, className }: ComboboxProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const optionId = (index: number) => `${inputId}-option-${String(index)}`;
  const creator = tone === "creator";
  const chosen = options.find((option) => option.value === value);
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // While typing, the query; otherwise the chosen option's label.
  const text = query ?? chosen?.label ?? "";
  const results = useMemo(() => filterCommands(options, query ?? ""), [options, query]);
  const { describedBy } = describeField(inputId, { hint, error });

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
  });

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const choose = (option: ComboboxOption | undefined) => {
    if (!option) return;
    onValueChange(option.value);
    setQuery(null);
    close();
  };
  const openAt = (index: number) => {
    setOpen(true);
    setActive(index);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        const at = results.findIndex((option) => option.value === value);
        openAt(event.altKey ? -1 : at >= 0 ? at : event.key === "ArrowDown" ? 0 : results.length - 1);
        return;
      }
      setActive((current) => moveActive(Math.max(current, event.key === "ArrowDown" ? -1 : 0), event.key, results.length) ?? -1);
      return;
    }
    if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault();
      choose(results[active]);
      return;
    }
    if (event.key === "Escape") {
      if (open) close();
      else setQuery(null);
      event.preventDefault();
    }
  };

  const expanded = open && results.length > 0;
  return (
    <FieldShell id={inputId} label={label} hint={hint} error={error} tone={tone} className={className}>
      <div className="relative">
        <div
          className={cn(
            "flex h-control-lg items-center gap-2 border px-3 text-body focus-within:focus-field lg:pointer-fine:h-control-md",
            !creator && "rounded-md text-fg",
            "transition-[border-color,background-color] duration-micro ease-standard motion-reduce:transition-none",
            fieldFrame({ tone, error: Boolean(error), within: true }),
          )}
        >
          <Icon icon={icons.search} size="sm" className={creator ? "text-creator-fg-muted" : "text-fg-tertiary"} />
          <input
            id={inputId}
            role="combobox"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            autoComplete="off"
            spellCheck={false}
            dir={text ? "auto" : undefined}
            placeholder={placeholder}
            value={text}
            onChange={(event) => {
              setQuery(event.target.value);
              openAt(-1);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={() => {
              setQuery(null);
              close();
            }}
            onKeyDown={onKeyDown}
            className={cn("h-full w-0 min-w-0 flex-1 bg-transparent text-start text-inherit outline-none", creator ? "placeholder:text-creator-fg-muted" : "placeholder:text-fg-tertiary")}
          />
          {name ? <input type="hidden" name={name} value={value ?? ""} /> : null}
        </div>
        {/* A listbox owns only options: the "nothing found" line is beside it, and an empty list is hidden. */}
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          hidden={!expanded}
          className={cn(
            "layer-popover absolute inset-x-0 top-full mt-1 max-h-row-photo overflow-y-auto overscroll-contain border p-1",
            creator ? "rounded-creator-card border-creator-line-strong bg-creator-surface text-creator-fg" : "rounded-md border-line-strong bg-surface-elevated text-fg",
          )}
        >
          {results.map((option, index) => {
            const isActive = index === active;
            const isChosen = option.value === value;
            return (
              <div
                key={option.value}
                id={optionId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={isActive}
                // Keep the focus in the field: a press on a row must not blur it before the click chooses.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => {
                  if (!isActive) setActive(index);
                }}
                onClick={() => choose(option)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") choose(option);
                }}
                className={cn(
                  "flex min-h-control-md cursor-default items-center gap-2 px-3 py-2 text-small pointer-coarse:min-h-touch-target pointer-coarse:text-body",
                  creator ? "rounded-creator-button [--color-focus:var(--color-creator-fg)]" : "rounded-sm",
                  // The active row: a fill and a 2 px frame inside its edge (an outline, so the rows at rest have none,
                  // also in forced colours, where even a transparent border is drawn).
                  isActive && (creator ? "bg-creator-accent text-creator-accent-fg focus-field" : "bg-selected text-selected-fg focus-field"),
                )}
              >
                <Icon icon={icons.confirm} size="sm" strong className={cn("shrink-0", !isChosen && "invisible")} />
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {option.label}
                </span>
                {option.hint ? (
                  <span dir="ltr" className={cn("shrink-0 text-caption", isActive ? "" : creator ? "text-creator-fg-muted" : "text-fg-tertiary")}>
                    {option.hint}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
        {open && results.length === 0 ? (
          <p
            className={cn(
              "layer-popover absolute inset-x-0 top-full mt-1 border px-3 py-4 text-small",
              creator ? "rounded-creator-card border-creator-line-strong bg-creator-surface text-creator-fg-muted" : "rounded-md border-line-strong bg-surface-elevated text-fg-secondary",
            )}
          >
            {emptyLabel}
          </p>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {open && query !== null ? resultsLabel(results.length) : ""}
        </p>
      </div>
    </FieldShell>
  );
}
