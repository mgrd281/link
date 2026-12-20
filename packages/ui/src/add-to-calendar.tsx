"use client";

import type { LucideIcon } from "lucide-react";

import { Button } from "./button";
import { icons } from "./icons";
import { Menu, type MenuItem } from "./menu";

export interface AddToCalendarItem {
  /** The calendar's name in words ("Google Kalender", "Outlook.com", "Andere Kalender (.ics)"); never a logo. */
  label: string;
  /** A neutral glyph from the registry (`icons.external` for a web calendar, `icons.download` for a file). */
  icon?: LucideIcon | undefined;
  /** A plain navigation (the provider's compose address), opened in a new tab: nothing loads before the tap. */
  href?: string | undefined;
  /** An action instead of an address (a file made on the device, the app's download bridge). */
  onSelect?: (() => void) | undefined;
}

export interface AddToCalendarProps {
  /** The button's words ("Zum Kalender hinzufügen"). */
  label: string;
  items: readonly AddToCalendarItem[];
  /** "creator": on a creator's page, in the creator's roles (ADR 0127); the list opens in place, in the theme. */
  tone?: "default" | "creator" | undefined;
  align?: "start" | "end" | undefined;
  className?: string | undefined;
}

/**
 * "Add to calendar" as a menu of calendars (ADR 0110 §13; ADR 0127, D2.2): a secondary button with the add-to-calendar
 * glyph, and one row per calendar with its name in words and a neutral glyph, no third-party logo. A web calendar is
 * a link that opens in a new tab and loads nothing before the tap; a file is an action. The caller builds the
 * addresses (title, time and place only, never a manage link).
 */
export function AddToCalendar({ label, items, tone = "default", align = "start", className }: AddToCalendarProps) {
  const rows: MenuItem[] = items.map((item) => ({
    label: item.label,
    icon: item.icon ?? (item.href !== undefined ? icons.external : icons.download),
    href: item.href,
    external: item.href !== undefined,
    onSelect: item.onSelect,
  }));
  return (
    <Menu
      tone={tone}
      align={align}
      items={rows}
      trigger={
        <Button variant="secondary" tone={tone} icon={icons.addToCalendar} className={className}>
          {label}
        </Button>
      }
    />
  );
}
