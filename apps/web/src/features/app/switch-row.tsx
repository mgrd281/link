"use client";

import { cn, Switch } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { haptic } from "@/lib/haptics";

import { Tile } from "./tile";

/** The hairline between a grouped list's rows, inset to the text (past the tile). */
const LIST_ROW =
  "relative gap-4 px-4 py-3 not-first:before:absolute not-first:before:start-16 not-first:before:end-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line";

/**
 * A switch with what it does beside it: one component for both places it stands in.
 * - In a form: framed like the fields around it.
 * - With an `icon`, in a grouped list (`ListGroup`): a row like its neighbours, the tile first (Settings › Sichtbarkeit,
 *   manual publishing, the media kit's status, Buchungen's options). It is the list's `<li>`.
 *
 * `id` names the switch, so a message elsewhere can lead to it. `disabled`: it cannot be used here. `busy`: what the
 * switch started is still on its way; it says so (`aria-disabled`, never `disabled`, so focus stays) and a press does
 * nothing. `locked`: the account cannot change it (a Pro setting on Free, ADR 0121), said the same way, so the switch
 * stays in the tab order and its description, which says why, is read with it. A module of its own, so a screen with one switch loads neither the forms nor another's screen.
 */
export function SwitchRow({
  icon,
  label,
  description,
  checked,
  onChecked,
  id: given,
  disabled = false,
  busy = false,
  locked = false,
}: {
  icon?: LucideIcon | undefined;
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChecked: (checked: boolean) => void;
  id?: string | undefined;
  disabled?: boolean | undefined;
  busy?: boolean | undefined;
  locked?: boolean | undefined;
}) {
  const auto = useId();
  const id = given ?? auto;
  const inert = busy || locked;
  const listed = icon !== undefined;
  const Row = listed ? "li" : "div";
  const describes = listed && description ? `${id}-description` : undefined;
  return (
    <Row className={cn("flex items-start", listed ? LIST_ROW : "justify-between gap-4 rounded-md border border-line bg-surface p-3")}>
      {listed ? <Tile icon={icon} /> : null}
      <label htmlFor={id} className={cn("grid gap-0.5", listed ? "min-w-0 flex-1" : "grid-cols-1")}>
        <span className={listed ? "text-body leading-snug" : "text-small font-medium"}>{label}</span>
        {description ? (
          <span id={describes} className={cn("text-fg-secondary", listed ? "text-small text-pretty" : "text-caption")}>
            {description}
          </span>
        ) : null}
      </label>
      <Switch
        id={id}
        aria-describedby={describes}
        aria-disabled={inert ? true : undefined}
        className={inert ? "opacity-disabled" : undefined}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => {
          if (inert) return;
          haptic();
          onChecked(value);
        }}
      />
    </Row>
  );
}
