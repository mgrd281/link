"use client";

import { useId, useState, type ReactNode } from "react";

import { Button } from "./button";
import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";
import { Sheet } from "./sheet";

export interface FilterSheetProps {
  /** The sheet's title and the trigger's label ("Filter"). */
  title: string;
  /** How many filters are on; shown on the trigger and read with its name. */
  activeCount: number;
  /** Read after the trigger's name while filters are on ("2 Filter aktiv"), as its description. */
  activeLabel: (count: number) => string;
  resetLabel: string;
  /** The button that closes the sheet ("{count} Ergebnisse zeigen", or "Fertig"). */
  doneLabel: string;
  closeLabel: string;
  onReset: () => void;
  /** Filters apply as they change; the done button only closes the sheet. */
  children: ReactNode;
  /** Controlled open state (optional). */
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  className?: string | undefined;
  /** Runs when a pull closes the sheet on a phone: the product's haptic tick (see `Sheet`). */
  onDragClose?: (() => void) | undefined;
}

/**
 * Filters for a long list, behind one button (A-11): on a phone they open in a sheet from the bottom
 * instead of four selects pushing the first row off the screen; on a laptop the sheet comes in from
 * the end. Filters apply as they change, so what the list shows is always what the sheet says.
 * Pair it with `ActiveFilters` above the list.
 *
 * Built on the kit's `Sheet` (D2.2): a pull down closes it on a phone, and focus goes back to the trigger. The sheet
 * itself takes focus when it opens (its title is read out), not its close button or its first field: focus put on
 * the close button popped its tooltip up ("Schließen") the moment the sheet opened, also after a tap.
 */
export function FilterSheet({ title, activeCount, activeLabel, resetLabel, doneLabel, closeLabel, onReset, children, open, onOpenChange, className, onDragClose }: FilterSheetProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  const countId = useId();
  const isOpen = open ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };
  return (
    <>
      <Button
        icon={icons.filter}
        className={className}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        // The name is the visible label (WCAG 2.5.3); how many filters are on is its description.
        aria-describedby={activeCount > 0 ? countId : undefined}
        onClick={() => setOpen(true)}
        trailing={
          activeCount > 0 ? (
            <span aria-hidden className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-caption font-semibold tabular-nums text-primary-fg">
              {activeCount}
            </span>
          ) : undefined
        }
      >
        {title}
      </Button>
      {activeCount > 0 ? (
        <span id={countId} hidden>
          {activeLabel(activeCount)}
        </span>
      ) : null}
      <Sheet
        open={isOpen}
        onOpenChange={setOpen}
        title={title}
        closeLabel={closeLabel}
        initialFocus="sheet"
        onDragClose={onDragClose}
        footer={
          // Beside each other where both labels fit; on a small phone, or with large text, below each other.
          <div className="flex w-full flex-wrap gap-3">
            <Button variant="ghost" size="lg" disabled={activeCount === 0} onClick={onReset}>
              {resetLabel}
            </Button>
            <Button variant="primary" size="lg" className="max-w-full grow" onClick={() => setOpen(false)}>
              {doneLabel}
            </Button>
          </div>
        }
      >
        <div className="grid content-start gap-6">{children}</div>
      </Sheet>
    </>
  );
}

/** One question in a FilterSheet ("Plan", "Status"): a group of chips under a heading. */
export function FilterGroup({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-3 text-small font-semibold text-fg">{legend}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

/**
 * A choice inside a FilterGroup: a toggle chip. Chosen chips carry a check and a stronger border, not
 * only a fill (WCAG 1.4.1, 1.4.11).
 */
export function FilterChip({ label, selected, onToggle, count }: { label: string; selected: boolean; onToggle: () => void; count?: number | undefined }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={cn(
        "inline-flex h-control-md items-center gap-2 rounded-full border px-4 text-small font-medium",
        "transition-[background-color,border-color,color] duration-micro ease-standard focus-visible:focus-ring",
        selected ? "border-line-input bg-selected text-selected-fg" : "border-line-strong bg-surface text-fg hover:bg-hover",
      )}
    >
      {selected ? <Icon icon={icons.confirm} size="sm" strong /> : null}
      {label}
      {count !== undefined ? <span className="text-caption tabular-nums text-fg-secondary">{count}</span> : null}
    </button>
  );
}

export interface ActiveFilter {
  key: string;
  label: string;
  onRemove: () => void;
}

/**
 * The filters that are on, as chips above the list, each with a remove button that says what it
 * removes ("Filter Pro entfernen"). Nothing renders when no filter is on.
 */
export function ActiveFilters({ label, filters, removeLabel, clearLabel, onClear }: { label: string; filters: readonly ActiveFilter[]; removeLabel: (filter: string) => string; clearLabel?: string | undefined; onClear?: (() => void) | undefined }) {
  if (filters.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {filters.map((filter) => (
        <span key={filter.key} className="inline-flex h-control-sm items-center gap-1 rounded-full border border-line-strong bg-surface ps-3 text-small">
          {filter.label}
          <button
            type="button"
            onClick={filter.onRemove}
            aria-label={removeLabel(filter.label)}
            className="relative grid size-control-sm place-items-center rounded-full text-fg-secondary transition-colors duration-micro hover:bg-hover hover:text-fg focus-visible:focus-ring before:absolute before:-inset-2 pointer-fine:before:hidden"
          >
            <Icon icon={icons.close} size="xs" strong />
          </button>
        </span>
      ))}
      {clearLabel && onClear ? (
        <Button variant="ghost" size="sm" onClick={onClear}>
          {clearLabel}
        </Button>
      ) : null}
    </div>
  );
}
