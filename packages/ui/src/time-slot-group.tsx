"use client";

import { useId } from "react";

import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";

export interface TimeSlot {
  /** The value sent with the form (an instant, `2027-03-28T09:30:00Z`). */
  value: string;
  /** The time as drawn ("10:30"), formatted by the caller with a pinned formatter (Latin digits, its hour cycle). */
  label: string;
  /** The full words read for it ("10:30 bis 11:30"), when the drawn time alone says too little. */
  accessibleLabel?: string | undefined;
  /** Why it cannot be chosen, in words ("ausgebucht"): drawn quiet and struck through, read with it. */
  unavailableLabel?: string | undefined;
}

export interface TimeSlotPeriod {
  /** The part of the day ("Vormittag", "Nachmittag", "Abend"). */
  label: string;
  slots: readonly TimeSlot[];
}

export interface TimeSlotGroupProps {
  /** One `name` per group: the radios' form field. */
  name: string;
  /** The group's name ("Uhrzeit"). */
  legend: string;
  /** Draw the legend for screen readers only (a step's heading already says it). */
  hideLegend?: boolean | undefined;
  /** A line under the legend (the zone: "Zeiten in Berlin"). */
  note?: string | undefined;
  /** The times, in parts of the day; one part may go without a label. */
  periods: readonly TimeSlotPeriod[];
  /** The chosen time's value. */
  value?: string | undefined;
  /**
   * With JavaScript the group is controlled through `onChange`. Without it (a GET form with an inline "Weiter"), leave
   * it out: `value` then only says which time is chosen first.
   */
  onChange?: ((value: string) => void) | undefined;
  /** "creator": on a creator's page, in the creator's roles (ADR 0127). */
  tone?: "default" | "creator" | undefined;
  className?: string | undefined;
}

/**
 * The times of a day as one radio group (ADR 0110 §8 and §18; ADR 0127, D2.2). Each time is a native radio inside its
 * label, so one tab stop leads into the group, the arrows move the choice, a form sends it without JavaScript, and a
 * screen reader hears "10:30, radio button, 3 of 12". Every target is at least 44 px tall and the figures are tabular,
 * so the columns line up.
 *
 * The chosen time is never colour alone: a check glyph comes before it and its frame is 2 px (the others have 1 px),
 * so it holds in forced colours too. In the creator tone it is the accent with its text and the frame in
 * `creator-accent-edge`; a time that cannot be chosen is `creator-fg-muted`, struck through and says why in words
 * (never the product's disabled grey). The grid takes three columns, four from 320 px of its own width, six from 640.
 */
export function TimeSlotGroup({ name, legend, hideLegend = false, note, periods, value, onChange, tone = "default", className }: TimeSlotGroupProps) {
  const creator = tone === "creator";
  const id = useId();
  const noteId = `${id}-note`;
  const wordId = (value: string) => `${id}-word-${value.replace(/[^\w-]/g, "")}`;
  return (
    <fieldset aria-describedby={note ? noteId : undefined} className={cn("@container grid min-w-0 gap-4", creator ? "text-creator-fg" : "text-fg", className)}>
      <legend className={cn("text-small font-semibold", hideLegend ? "sr-only" : "mb-1")}>{legend}</legend>
      {note ? (
        <p id={noteId} className={cn("text-small font-regular", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>
          {note}
        </p>
      ) : null}
      {periods.map((period, index) => {
        const periodId = `${id}-period-${String(index)}`;
        return (
          <div key={period.label || index} role="group" aria-labelledby={period.label ? periodId : undefined} className="grid gap-2">
            {period.label ? (
              <p id={periodId} className={cn("text-caption font-medium", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>
                {period.label}
              </p>
            ) : null}
            <div className="grid grid-cols-3 gap-2 @preview-compact:grid-cols-4 @prose:grid-cols-6">
              {period.slots.map((slot) => {
                const unavailable = slot.unavailableLabel !== undefined;
                return (
                  <label
                    key={slot.value}
                    // The chosen look follows the radio itself (`has-checked`), never the `value` prop: without
                    // JavaScript the browser moves the choice, and the frame, the fill and the check move with it.
                    className={cn(
                      "group/slot relative flex min-h-touch-target flex-col items-center justify-center px-2 py-1 text-small tabular-nums has-focus-visible:focus-ring",
                      "transition-colors duration-micro motion-reduce:transition-none",
                      creator ? "rounded-creator-button [--color-focus:var(--creator-fg)]" : "rounded-md",
                      unavailable
                        ? cn("cursor-not-allowed border", creator ? "border-creator-line text-creator-fg-muted" : "border-line text-fg-secondary")
                        : cn(
                            "cursor-pointer border font-medium has-checked:border-emphasis has-checked:font-semibold",
                            creator
                              ? "border-creator-line-strong bg-creator-surface not-has-checked:hover:bg-creator-surface-2 has-checked:border-creator-accent-edge has-checked:bg-creator-accent has-checked:text-creator-accent-fg"
                              : "border-line-input bg-surface-elevated not-has-checked:hover:bg-hover has-checked:border-primary has-checked:bg-selected has-checked:text-selected-fg",
                          ),
                    )}
                  >
                    <input
                      type="radio"
                      name={name}
                      value={slot.value}
                      disabled={unavailable}
                      aria-label={slot.accessibleLabel}
                      aria-describedby={unavailable ? wordId(slot.value) : undefined}
                      {...(onChange ? { checked: slot.value === value, onChange: () => onChange(slot.value) } : { defaultChecked: slot.value === value })}
                      className="sr-only"
                    />
                    <span className="flex items-center gap-1">
                      {/* Every time carries the check; only the chosen one shows it. */}
                      {unavailable ? null : <Icon icon={icons.confirm} size="sm" strong className="hidden shrink-0 group-has-checked/slot:block" />}
                      <span className={cn(unavailable && "line-through")}>{slot.label}</span>
                    </span>
                    {unavailable ? (
                      <span id={wordId(slot.value)} className="text-caption font-regular">
                        {slot.unavailableLabel}
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
