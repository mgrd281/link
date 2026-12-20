"use client";

import type { LucideIcon } from "lucide-react";
import { forwardRef, type InputHTMLAttributes } from "react";

import { Icon } from "./icon";
import { icons } from "./icons";
import { cn } from "./lib/cn";

export interface RadioCardProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size" | "children" | "checked" | "onChange" | "className"> {
  /** Groups the cards: one `name` per question, inside a `<fieldset>` with a `<legend>`. */
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  /** The choice's name. */
  label: string;
  /** One line on what it does ("Ein Block verschwindet für Besucher"). */
  hint?: string | undefined;
  /** A glyph before the words (a service's kind). */
  icon?: LucideIcon | undefined;
  /**
   * Why it cannot be chosen, in words ("ausgebucht", "geschlossen"): shown in the card and read with it. Makes it
   * unavailable. An unavailable choice is never told by colour alone.
   */
  unavailableLabel?: string | undefined;
  /** "creator": on a creator's page, in the creator's roles (ADR 0127). */
  tone?: "default" | "creator" | undefined;
  className?: string | undefined;
}

/**
 * One radio choice drawn as a card: its name and one line on what it does (promoted from the team console's report
 * decision, ADR 0127, D2.2). The whole card is the radio's label, so a tap anywhere chooses it, the arrow keys move
 * through the group, and a screen reader hears "radio button, 2 of 4". It holds no other control: a card is one
 * target. A choice that leads straight on, with no "Weiter", is a `Card` link instead (ADR 0110 §8).
 *
 * The chosen card carries a frame and a fill, never colour alone: in the product a 2 px frame in `primary` (1 px for
 * the others) and the system's own radio, its dot in `primary` too (`accent-primary`, the console's black and grey in
 * the dashboard), beside a semibold name; in `tone="creator"` the radio is hidden and the chosen card shows a check glyph with a 2 px
 * frame in `creator-accent-edge` (the creator's foreground where the accent is too faint against the surface) on the
 * accent fill. An unavailable card is quiet (`creator-fg-muted` in a creator's tone, never the product's disabled grey) and says why
 * in words. Forced colours keep the radio's dot or the check glyph and the frame.
 */
export const RadioCard = forwardRef<HTMLInputElement, RadioCardProps>(function RadioCard(
  { name, value, checked, onChange, label, hint, icon, unavailableLabel, disabled, tone = "default", className, ...props },
  ref,
) {
  const unavailable = disabled === true || unavailableLabel !== undefined;
  const creator = tone === "creator";
  const words = (
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span className="text-small">{label}</span>
      {hint ? <span className={cn("text-caption font-regular", creator ? (checked ? "text-creator-accent-fg" : "text-creator-fg-muted") : "text-fg-secondary")}>{hint}</span> : null}
      {unavailableLabel ? <span className={cn("text-caption font-medium", creator ? "text-creator-fg-muted" : "text-fg-secondary")}>{unavailableLabel}</span> : null}
    </span>
  );
  if (creator) {
    return (
      <label
        className={cn(
          "flex min-h-touch-target items-start gap-3 rounded-creator-card border-emphasis px-3 py-3 [--color-focus:var(--creator-fg)] has-focus-visible:focus-ring",
          "transition-colors duration-micro motion-reduce:transition-none",
          checked
            ? "border-creator-accent-edge bg-creator-accent font-semibold text-creator-accent-fg"
            : unavailable
              ? "cursor-not-allowed border-creator-line bg-creator-surface text-creator-fg-muted"
              : "cursor-pointer border-creator-line-strong bg-creator-surface text-creator-fg hover:bg-creator-surface-2",
          className,
        )}
      >
        <input ref={ref} type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={unavailable} className="sr-only" {...props} />
        {icon ? <Icon icon={icon} size="sm" className="mt-0.5 shrink-0" /> : null}
        {words}
        {/* The check holds its place, so the words never move when the choice does. */}
        <Icon icon={icons.confirm} size="sm" strong className={cn("mt-0.5 shrink-0", !checked && "invisible")} />
      </label>
    );
  }
  return (
    <label
      className={cn(
        "flex min-h-touch-target cursor-pointer items-start gap-3 rounded-md border px-3 py-3 transition-colors duration-micro motion-reduce:transition-none",
        // Chosen: a 2 px frame in the primary role and the fill (the dot alone is 16 px); the others 1 px.
        checked ? "border-emphasis border-primary bg-selected font-semibold" : "border-line hover:bg-hover",
        unavailable && "cursor-not-allowed opacity-secondary",
        className,
      )}
    >
      <input ref={ref} type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={unavailable} className="mt-1 size-icon-sm shrink-0 accent-primary focus-visible:focus-ring" {...props} />
      {icon ? <Icon icon={icon} size="sm" className="mt-0.5 shrink-0 text-fg-secondary" /> : null}
      {words}
    </label>
  );
});
