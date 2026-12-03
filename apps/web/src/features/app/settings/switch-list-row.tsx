"use client";

import { Switch } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { haptic } from "@/lib/haptics";

import { Tile } from "../list";

/**
 * A row of the grouped list with a switch: the tile, the label and what it does, then the switch. Used by
 * Settings › Sichtbarkeit, by its manual-publishing group (ADR 0098) and by the media kit's editor (ADR 0095), whose
 * switches belong to the same kind of list. A module of its own, so none of them has to load another's screen.
 * `id` names the switch, so a message elsewhere can lead to it. `busy`: what the switch started is still on its way
 * (manual publishing); it says so (`aria-disabled`, never `disabled`, so focus stays) and a press does nothing.
 */
export function SwitchListRow({
  icon,
  label,
  description,
  checked,
  onChecked,
  id: given,
  busy = false,
}: {
  icon: LucideIcon;
  label: string;
  description: ReactNode;
  checked: boolean;
  onChecked: (checked: boolean) => void;
  id?: string | undefined;
  busy?: boolean | undefined;
}) {
  const auto = useId();
  const id = given ?? auto;
  return (
    <li className="relative flex items-start gap-4 px-4 py-3 not-first:before:absolute not-first:before:start-16 not-first:before:end-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line">
      <Tile icon={icon} />
      <label htmlFor={id} className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-body leading-snug">{label}</span>
        <span id={`${id}-description`} className="text-small text-pretty text-fg-secondary">
          {description}
        </span>
      </label>
      <Switch
        id={id}
        aria-describedby={`${id}-description`}
        aria-disabled={busy ? true : undefined}
        className={busy ? "opacity-disabled" : undefined}
        checked={checked}
        onCheckedChange={(value) => {
          if (busy) return;
          haptic();
          onChecked(value);
        }}
      />
    </li>
  );
}
